# 배포 원장

> 상시 로드 아님. **「배포 시작하자」 때 이 파일부터 연다.** 칸의 뜻 · 규칙 = [설계서](../docs/2026-10-27-real-pg-test-deploy-ledger-design.md) §3 · 코드 배포 순서 = [OPS.md](OPS.md) §2-2(여기는 가리키기만).
> 계산 = `packages/backend` 에서 `node scripts/deploy-ledger.mjs`(읽기 전용 git · 이번 pull 에 딸려 가는 것 · 받았지만 아직 안 도는 것 · 카드 상태).
> **이 파일을 쓸 때마다** 카드 상태를 다시 계산해 STATUS-FEED 카드 · §0 목록 줄을 맞춘다(그 줄은 계산 결과의 사본 · ★1105 목록이 STATUS 에서 FEED §0 으로 옮김). SQL 원문은 여기 한 곳(설계서에는 id 만).
> 명령은 응답 하나에 하나 · 되돌리기 블록은 답에 붙이지 않는다 · 발송을 멈추는 명령은 「그때 단독」.

## 머리

- pulled_head: 62ab9123 · 2027-01-02 오후 · Harold 서버 출력(git pull 4ae65b42..62ab9123 · C228-H1) · 그 전 4ae65b42 · 2027-01-02 05:52 · Harold 서버 출력(git pull 91e00231..4ae65b42 · 8c9c61a4 제안 페이지 원본 + C227-H1) · 그 전 91e00231 · 2026-12-31 09:33 · Harold 서버 출력(git pull f6723e48..91e00231 · C226-H1) · 그 전 f6723e48 · 2026-12-31 05:09 · Harold 서버 출력(git pull ce29af5a..f6723e48 · C202-H11 f8d28dc5 + C225-H1 f6723e48) · 그 전 ce29af5a · 2026-12-31 02:00 전 · Harold 서버 출력(git pull 3921e878..ce29af5a · C202-H10) · 그 전 3921e878 · 2026-12-31 00:12 · Harold 서버 출력(git pull 89cb650a..3921e878 · C224-H1 커밋 둘 + C223 전용 제안 페이지 커밋 넷(packages 0)) · 그 전 89cb650a · 2026-12-30 13:26 · Harold 서버 출력(git pull 75ec66ff..89cb650a · C223-H1 + C220-H1 · 커밋 셋) · 그 전 75ec66ff · 2026-12-30 10:35 · Harold 서버 출력(git pull 98696986..75ec66ff · C214-H1 + C222-H1) · 그 전 98696986 · 2026-12-29 17:0x · Harold 서버 출력(git pull 3135cbce..98696986 · Fast-forward · 47 files · C221-H1 + C218-H1 · package.json 0) · 그 전 3135cbce · 2026-12-29 12:3x(C217-H1 결과 줄) · 그 전 4b278c28 · 2026-12-29 00:28 앞 · Harold 서버 출력(git pull 8ecdfa42..4b278c28 · Fast-forward · 11 files · C216-H1 · package.json 0) · 그 전 8ecdfa42 · 2026-12-28 22:10 앞 · Harold 서버 출력(git pull 6b114f77..8ecdfa42 · Fast-forward · 22 files · C202-H9 + C215-H1 · package.json 0) · 그 전 6b114f77 · 2026-12-28 13:31 · Harold 서버 출력(git pull 3696bfd3..6b114f77 · Fast-forward · 5 files · C213-H1) · 그 전 3696bfd3 · 2026-12-28 08:57 · Harold 서버 출력(git pull 5f06da0b..3696bfd3 · Fast-forward · 17 files · C212-H1) · 그 전 5f06da0b · 2026-12-28 07:54 · Harold 서버 출력(git pull f0cb3b33..5f06da0b · Fast-forward · 7 files · C211-H1) · 그 전 f0cb3b33 · 2026-12-27(C202-H8 결과 줄) · 그 전 94cc4ff2 · 2026-12-26 14:48 · Harold 서버 출력(git pull 74b5c30c..94cc4ff2 · Fast-forward · 17 files · C210-H1 · package.json 0) · 그 전 74b5c30c · 2026-12-25 07:01 전(C208-H1 결과 줄 = 백엔드 빌드 07:01 · 받은 시각은 안 적힘) · 그 전 e56bfa9d · 2026-12-25 01:06 · Harold 서버 출력(git pull cfef81fb..e56bfa9d · Fast-forward · 40 files · C209-H1 · 운영 문서 · package.json 0) · 그 전 cfef81fb · 2026-12-24 22:59 · Harold 서버 출력(git pull 93b3a760..cfef81fb · Fast-forward · 68 files · C207-H1 · package.json 0) · 그 전 93b3a760 · 2026-12-24 07:59 확인 · Harold 서버 출력(HEAD=93b3a760 · C205 두 커밋) · 그 전 69ee3548 · 2026-12-23 02:34 · Harold 서버 출력(git pull 5b2fd69e..69ee3548 · C197 · C199 · C201 · C202 · package.json 0) · 그 전 1a7a8c38 · 2026-12-19 21:2x · Harold 서버 출력(git pull b18d497a..1a7a8c38 · Fast-forward · 67 files · C195-H1 · C194 문서 · C193 결과 문서 · package.json 0) · 그 전 b18d497a · 2026-12-17 22:0x · Harold 서버 출력(git pull 45a1c63f..b18d497a · Fast-forward · 30 files · C193-H1 · 1216 문서 커밋 둘 · package.json 0) · 그 전 45a1c63f · 2026-12-16 19:4x · Harold 서버 출력(git pull 21a39509..45a1c63f · Fast-forward · 154 files · C188-H1 · C190-H1(C189 · C190 · C191) · C192-H2 · package.json 0) · 그 전 21a39509 · 2026-12-16 17:0x · Harold 서버 출력(git pull 0aa1f2b0..21a39509 · Fast-forward · 50 files · C192-H1 · package.json 0) · 그 전 0aa1f2b0 · 2026-12-14 16:5x · Harold 서버 출력(git pull 799175f8..0aa1f2b0 · Fast-forward · 17 files · C186-H1 · C187-H1 · package.json 0) · 그 전 799175f8 = 서버가 이미 받아 둠(원장 미기록 · 0b9ff1de..799175f8 커밋 1 · 1213 비토 콘솔 후속 · 이번 빌드에 함께 반영) · 그 전 0b9ff1de · 2026-12-12 12:2x · Harold 서버 출력(git pull 401030a3..0b9ff1de · Fast-forward · 4 files · C185-H1 · package.json 0) · 그 전 401030a3 · 2026-12-11 23:0x · Harold 서버 출력(git pull e155dfc3..401030a3 · Fast-forward · 7 files · C183-H2 · package.json 0) · 그 전 e155dfc3 · 2026-12-11 21:2x · Harold 서버 출력(git pull 0a1f97cd..e155dfc3 · Fast-forward · 18 files · C184-H1 · package.json 0) · 그 전 0a1f97cd · 2026-12-11 10:0x · Harold 서버 출력(git pull 4f8f5024..0a1f97cd · Fast-forward · 31 files · C183-H1 · package.json 0) · 그 전 4f8f5024 = 서버가 이미 받아 둠(원장 미기록 · 4ce23f7d..4f8f5024 커밋 8 · 이번 빌드에 함께 반영) · 그 전 4ce23f7d · 2026-12-09 11:3x · Harold 서버 출력(git pull d2354863..4ce23f7d · Fast-forward · 9 files · C182-H2 · package.json 0) · 그 전 d2354863 · 2026-12-09 09:4x · Harold 서버 출력(git pull 50683bd7..d2354863 · Fast-forward · 62 files · cc1cb7c0 싱크 경보 + C182 · package.json 0) · 그 전 50683bd7 · 2026-12-08 17:0x · Harold 서버 출력(git pull a903943f..50683bd7 · Fast-forward · 24 files · C181 · package.json 0) · 그 전 a903943f · 2026-12-08 12:2x · Harold 서버 출력(git pull a785565b..a903943f · Fast-forward · 27 files · C180 · package.json 0) · 그 전 a785565b · 2026-12-07 22:3x · Harold 서버 출력(git pull 3eb8036f..a785565b · Fast-forward · 150 files · C179) · 그 전 3eb8036f · 2026-12-07 13:2x · Harold 서버 출력(git pull 1129828c..3eb8036f · Fast-forward · 8 files · C178-H2 + e4b4d5fe 문서) · 그 전 1129828c · 2026-12-05 20:5x · Harold 서버 출력(git pull c9699f50..1129828c · Fast-forward · 59 files · C178) · 그 전 c9699f50 · 2026-12-04 14:5x · Harold 서버 출력(git pull d8ab02ab..c9699f50 · Fast-forward · 55 files · C176 ce052991 + C177 c9699f50) · 그 전 d8ab02ab · 2026-12-04 07:3x · Harold 서버 출력(git pull 82419526..d8ab02ab · Fast-forward 100 files · C172 · C173 · C175 · C175-F · 7864975e 문서) · 그 전 82419526 · 2026-12-03 22:1x · Harold 서버 출력(git pull ef50a1f7..82419526 · Fast-forward · 19 files · C174 맞춤 제안 정제) · 그 전 ef50a1f7 · 2026-12-03 20:3x · Harold 서버 출력(git pull 985fc263..ef50a1f7 · Fast-forward · 19 files · 맞춤 제안 0e3ae340 · 공통 문안 ef50a1f7 · 설계서 docs/2026-12-03-pitch-template-design.md) · 그 전 985fc263 · 2026-12-03 01:16 앞 · Harold 서버 출력(git pull fe6308e3..985fc263 · Fast-forward · 5 files · 신사에그 세션 한 커밋 · dist 에 드는 파일 0 = scripts 둘 · __tests__ 하나 · docs 둘 → 이 창 백엔드 빌드 없음 · deployed_head 는 그대로 두고 다음 백엔드 빌드 때 함께 오른다 · 서버에서 한 일 = 시드 재실행 --profile=derma --replace-drafts(옛 문안 초안 7 지우고 다시 만듦 · 함께 시작되는 12쌍 같이 받기 · 여정 9 켬 · 자동마케팅 6 · 보관함 6) → 발표 파일 새 주소로 다시 올림(01:16 · 옛 파일 삭제 · 열람 문자 · 우클릭 막기 · 가림막 = Harold 화면 확인) → .env 둘(SYNTHETIC_SYNC_KEYS 에 피부과 쌍 덧붙여 쌍 2 · WATCH_LOGIN_IDS 에 시연 아이디 덧붙임 · 백업 = 서버 홈 env-backup-backend-202612021621) → loading=0 → pm2 restart targetup-backend --update-env 01:22(새 PID 1578767 · restarts 4 · 다른 프로세스 그대로) → 2분 뒤 online · unstable 0 · script path dist/app.js · 워커 시작 줄 「키 3개 · 자사몰 키 1개」(키 = DEMO_SYNC 하나 + SYNTHETIC 쌍 둘) · 에러 로그 재시작 뒤 새 줄 1 = 자사몰 합성 키의 7일 창 밖 안내) · 그 전 fe6308e3 · 2026-12-02 23:5x · Harold 서버 출력(git pull f64d652c..fe6308e3 · Fast-forward · 37 files · C171 + 신사에그 40e51fa1 · c7b8acba) · 그 전 f64d652c · 2026-12-02 13:0x · Harold 서버 출력(원장 C170-H1 결과 줄 = 서버 pull Fast-forward 57 files · HEAD f64d652c) · 그 전 a13892b9 · 2026-11-30 08:0x · Harold 서버 출력(원장 C169-H1 결과 줄 = pull 4f5712bc..a13892b9 Fast-forward 20 파일 · bc7684d3 함께) · 그 전 4f5712bc · 2026-11-27 18:50 · Harold 서버 출력(git rev-parse = 4f5712bc · C167 · pull 출력은 받지 못함 = Harold 「실행함」) · 그 전 37bd34cc · 2026-11-27 16:37 · Harold 서버 출력(git pull 6d781a80..37bd34cc · Fast-forward · 10 파일 · C168 + 문서 c021e006) · 그 전 6d781a80 · 178cb853 = 1127 다른 세션(원장 C166 「1127 결과」 줄 · R110) · 그 전 2871b0cc · 2026-11-26 19:2x · Harold 서버 출력(배포 뒤 확인의 git log -1 = 2871b0cc 2026-11-26 17:39:46 +0900 · C165 · pull 출력은 받지 못함 = Harold 「이거까지 실행함」) · 그 전 97be7612 · 2026-11-26 15:2x · Harold 서버 출력(git log -1 = 97be7612 · 슈퍼관리자 스위치 설명 글 · C164 뒤 정리) · 그 전 42b44a54 · 2026-11-26 12:2x · Harold 서버 출력(배포 뒤 확인의 git log -1 = 42b44a54 · C164 배포 B · pull 출력은 받지 못함 = Harold 「이거까지 했어」) · 그 전 e6c10867 · 2026-11-26 08:0x · Harold 서버 출력(git pull 17367a73..e6c10867 · Fast-forward · 3 파일 · C164 배포 A) · 그 전 17367a73 · 2026-11-25 23:0x · Harold 서버 출력(git pull 6c8e4f76..17367a73 · C163 + 다른 세션 약관 커밋 fb0f42ea) · 그 전 6c8e4f76 · 2026-11-25 19:2x · Harold 서버 출력(git pull 8c920ec3..6c8e4f76 · Fast-forward · 17 파일 · C162 둘째) · 그 전 8c920ec3 · 2026-11-25 15:4x · Harold 서버 출력(git pull 1b0b3b14..8c920ec3 · Fast-forward · 36 파일 · C162) · 그 전 1b0b3b14 · 2026-11-25 · Harold 서버 출력(git pull · git rev-parse = 1b0b3b14 · 배포 직전 서버 HEAD = 81028acd = origin/main 실측 · 11-14 ~ 11-24 의 받음은 이 줄에 안 적혔다) · 그 전 a7426275 · 2026-11-14 · Harold 서버 출력(git pull 로 a7426275 받음 · root 셸에서 받아 소유가 root 가 됨 → `chown -R administrator` 로 되돌림 · root_owned_left=0 · 장비 전환 뒤 새 장비 `git rev-parse --short HEAD` = a7426275) · 그 전 38c3671f · 2026-11-14 · Harold 서버 출력(git pull 5b7c709d..38c3671f · Fast-forward · 52 파일 5060+ 373- · C133 배포 A + B 38c3671f · 원장 문서 b8bda11a · 장비 = 전환 전 .62 = Xeon 6325P · tailnet 100.88.72.107) · 그 전 5b7c709d · 2026-11-13 · Harold 서버 출력(git pull f3623b12..5b7c709d · Fast-forward · 42 파일 2103+ 101- · C131 c5b199d7 · C132 5b7c709d) · 그 전 f3623b12 · 2026-11-13 오전 · C130(Harold 「배포 완료했고」 · 서버 출력 이 원장에 없음) · 그 전 ddbea40c · 2026-11-12 · Harold 서버 출력(git rev-parse HEAD = ddbea40c3fd1) · 그 전 1a3fbdbf · 2026-11-11 · Harold 서버 출력(git log -1) · 그 전 d8b5367d · 그 전 0c955aab · 2026-11-11 · Harold 서버 출력(git pull ede69d59..0c955aab · C125 14 파일 836+ 30-) · 그 전 ede69d59 · 2026-11-11 · Harold 서버 출력(C124-P1 리허설 출력의 HEAD ede69d59 · 스크립트 · 문서 · 빌드 · 재시작 없음) · 그 사이 5ed096e5(C123) pull = 1110 밤(서버 출력이 이 원장에 없음) · 그 전 23ede51c · 2026-11-10 · Harold 서버 출력(git log -1 = 23ede51c 2026-11-10 19:03:02 +0900 · C122 2차 28 파일) · 그 전 3f5f21ce · 2026-11-10 · Harold 서버 출력(git pull d7a97ce5..3f5f21ce · ecosystem.config.js · C121 원장 문서 셋) · 그 전 d7a97ce5 · 2026-11-10 · Harold 서버 출력(git log -1 = d7a97ce5 2026-11-10 13:00:22 +0900 · 1110 C121 인비토 합성 데이터 v3 1층) · 그 전 da47c9f7(원장 문서만) · 그 전 b44a9cf8(1110 C120 · 서버 출력 b44a9cf8 2026-11-10 07:12:24 +0900)
- deployed_head: 62ab9123 · 2027-01-02 15:32 · Harold 서버 출력(C228-H1 = 백엔드 · 프론트 build:safe → loading 0 · fixing 0 · video 0 → pm2 reload 15:32:47 · online · unstable 0) · 그 전 4ae65b42 · 2027-01-02 05:55 · Harold 서버 출력(C227-H1 = 백엔드 build:safe 만 · loading 0 · fixing 0 · video 0 → pm2 reload 05:55:07 · online · unstable 0) · 그 전 91e00231 · 2026-12-31 09:36 · Harold 서버 출력(C226-H1 = 프론트 build:safe 만 · 백엔드 실행 코드 변경 0 이라 재시작 없음 · 백엔드는 f6723e48 로 도는 중) · 그 전 f6723e48 · 2026-12-31 05:13 · Harold 서버 출력(C202-H11 + C225-H1 함께 = 백엔드 05:10 · 프론트 05:12 build:safe → loading 0 · fixing 0 · video 0 → pm2 reload 05:13:36 · online · unstable 0) · 그 전 ce29af5a · 2026-12-31 02:06 · Harold 서버 출력(C202-H10 = 백엔드 build:safe 02:00 → loading 0 · fixing 0 · video 0 → pm2 reload 02:06:17 · online · unstable 0) · 그 전 3921e878 · 2026-12-31 00:34 · Harold 서버 출력(C224-H1 = 백엔드 00:13 · 프론트 00:31 build:safe → loading 0 · fixing 0 · video 0 → pm2 reload 00:34:23 · online · unstable 0) · 그 전 89cb650a · 2026-12-30 13:48 · Harold 서버 출력(C223-H1 + C220-H1 = 백엔드 · 프론트 13:46 build:safe → loading 0 · fixing 0 → pm2 reload 13:48:52 · online · unstable 0) · 그 전 75ec66ff · 2026-12-30 10:41 · Harold 서버 출력(C214-H1 + C222-H1 = 백엔드 10:36 · 프론트 10:38 build:safe → pm2 reload 10:41:30 · online · /health 200) · 그 전 98696986 · 2026-12-29 17:17 · Harold 서버 출력(C221-H1 + C218-H1 = 백엔드 17:07 · 프론트 build:safe → loading 0 · fixing 0 → pm2 reload 17:17:20 · online · /health 200) · 그 전 3135cbce · 2026-12-29 12:42(C217-H1 결과 줄) · 그 전 4b278c28 · 2026-12-29 00:42 · Harold 서버 출력(C216-H1 = 백엔드 00:28 · 프론트 build:safe → loading 0 · fixing 0 → pm2 reload 00:42:31 · online · /health 200) · 그 전 8ecdfa42 · 2026-12-28 22:15 · Harold 서버 출력(C202-H9 + C215-H1 = 백엔드 22:11 · 프론트 22:12 build:safe → loading 0 · fixing 0 → pm2 reload 22:15:27 · online · /health 200) · 그 전 6b114f77 · 2026-12-28 13:45 · Harold 서버 출력(C213-H1 = 백엔드 13:42 build:safe → loading 0 → pm2 reload 13:45:14 · online · /health 200) · 그 전 3696bfd3 · 2026-12-28 09:00 · Harold 서버 출력(C212-H1 = 백엔드 08:57 · 프론트 08:59 build:safe → loading 0 → pm2 reload 09:00:17 · online · /health 200) · 그 전 5f06da0b · 2026-12-28 07:57 · Harold 서버 출력(C211-H1 = 백엔드 07:55 · 프론트 07:57 build:safe → loading 0 → pm2 reload 07:57:17 · online · /health 200) · 그 전 f0cb3b33 · 2026-12-27 21:45(C202-H8 결과 줄) · 그 전 94cc4ff2 · 2026-12-26 15:23 · Harold 서버 출력(C210-H1 = 백엔드 14:49 · 프론트 14:52 build:safe → loading 0 → pm2 reload 15:23:13 · online · /health 200 · 새 env 이름 표시는 시험 파일뿐이라 reload) · 그 전 74b5c30c · 2026-12-25 07:20 · Harold 서버 출력(C208-H1 결과 줄 = reload 07:20:10 · online · /health 200) · 그 전 e56bfa9d · 2026-12-25 01:10 · Harold 서버 출력(백엔드 · 프론트 build:safe → loading 0 → pm2 reload 01:10:51) · 그 전 cfef81fb · 2026-12-24 23:06 · Harold 서버 출력(백엔드 build:safe → C207-M1 과 함께 멈춤 · 시작 23:06:02 → 프론트 build:safe 23:09) · 그 전 93b3a760 · 2026-12-24 07:29 · Harold 서버 출력(재시작 07:29:58 · dist slide 5 · owner 3 · wheel 1) · 그 전 69ee3548 · 2026-12-23 02:48 · Harold 서버 출력(H1 넷 · build:safe 둘 · restart --update-env · C197 · C199 · C201 · C202 · package.json 0) · 그 전 1a7a8c38 · 2026-12-19 21:5x · C195-H1(백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C195-H1 결과 줄) · 그 전 b18d497a · 2026-12-17 22:07 · C193-H1(C193-DDL-1 먼저 · C193-G1 root 둘 · 백엔드 build:safe · 프론트 변경 0 · loading=0 → pm2 reload targetup-backend · 확인 = C193-H1 결과 줄) · 그 전 45a1c63f · 2026-12-16 19:57 · C188-H1 · C190-H1 · C192-H2 한 판(C190-DDL-1 먼저 · 백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 확인 = 세 항목 결과 줄) · 그 전 21a39509 · 2026-12-16 17:0x · C192-H1(백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C192-H1 결과 줄) · 그 전 0aa1f2b0 · 2026-12-14 16:56 · C186-H1 · C187-H1(백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 799175f8 함께 · 확인 = C187-H1 결과 줄) · 그 전 0b9ff1de · 2026-12-12 12:24 · C185-H1(백엔드 build:safe · 프론트 변경 0 · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C185-H1 결과 줄) · 그 전 401030a3 · 2026-12-11 23:1x · C183-H2(백엔드 build:safe · 프론트 변경 0 · loading=0 → pm2 reload targetup-backend · 확인 = C183-H2 결과 줄) · 그 전 e155dfc3 · 2026-12-11 22:05 · C184-H1(C184-DDL-1 먼저 · 백엔드 · 프론트 build:safe · loading=0 → pm2 reload targetup-backend · 확인 = C184-H1 결과 줄) · 그 전 0a1f97cd · 2026-12-11 10:15 · C183-H1(백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C183-H1 결과 줄 · 4ce23f7d..4f8f5024 커밋 8 함께) · 그 전 4ce23f7d · 2026-12-09 12:02 · C182-H2(백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C182-H2 결과 줄) · 그 전 d2354863 · 2026-12-09 09:5x · C182-H1(백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C182-H1 결과 줄) · 그 전 50683bd7 · 2026-12-08 17:04 · C181-H1(프론트 build:safe 만 · 백엔드 바뀐 파일 = 시험 하나라 빌드 · 재시작 0 · 확인 = C181-H1 결과 줄) · 그 전 a903943f · 2026-12-08 12:36 · C180-H1(백엔드 · 프론트 build:safe · loading=0 → pm2 reload targetup-backend · 확인 = C180-H1 결과 줄) · 그 전 a785565b · 2026-12-07 22:44 · C179-H1(DDL-1 ~ 4 먼저 · 백엔드 · 프론트 build:safe · loading=0 → pm2 reload targetup-backend · 확인 = C179-H1 결과 줄) · 그 전 3eb8036f · 2026-12-07 13:31 · C178-H2(백엔드 build:safe · 프론트 변경 0 · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C178-H2 결과 줄) · 그 전 1129828c · 2026-12-05 21:04 · C178-H1(백엔드 · 프론트 build:safe · loading=0 → pm2 reload targetup-backend · 확인 = C178-H1 결과 줄) · 그 전 c9699f50 · 2026-12-04 15:0x · C176-H1(C177 과 한 번 · 백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C176-H1 결과 줄) · 그 전 d8ab02ab · 2026-12-04 07:4x · C172-H1(C173-H1 · C175-H1 · C175-F-H1 과 한 번 · 백엔드 · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 확인 = C172-H1 결과 줄) · 그 전 82419526 · 2026-12-03 22:2x · C174-H1(C174-DDL-1 먼저 · 백엔드 · 프론트 build:safe · 적재 0 한 줄 → pm2 restart targetup-backend --update-env · 확인 = C174-H1 결과 줄) · 그 전 ef50a1f7 · 2026-12-03 20:36 · 맞춤 제안 배포(새 SQL countPitchOpens 실 PG 먼저 = EXPLAIN ANALYZE 24ms · Seq Scan audit_logs 88,457행 · 백엔드 build:safe 20:32 「[verify-dist] 통과 — .js 941개 문법 · 두 판 3764개 파일 일치」 · 프론트 build:safe(lazy 청크 59건 실존 · 비literal 동적 import 0) · 적재 0 한 줄(loading=0) → pm2 restart targetup-backend --update-env(원장 restart-env) · 확인 = HEAD ef50a1f7 · online · uptime 4m · restarts 5 · unstable 0 · script path dist/app.js · dist grep 공통 문안 1 · admin-pitch 1 · PitchPage 청크 · 에러 로그 재시작 뒤 새 줄 = [demo-data] 자사몰 합성 7일 창 밖 안내 1(01:22 재시작과 같은 종류) · 이 판에 985fc263 함께 실림 = 받았지만 안 돌던 것 해소 · 여미지 F(미커밋)는 안 실림) · 그 전 fe6308e3 · 2026-12-02 23:5x · C171-H1(백엔드 build:safe 23:47 · 적재 0 restart --update-env · 프론트 변경 0 · 신사에그 40e51fa1 · c7b8acba 같은 판 · 확인 = C171-H1 결과 줄) · 그 전 f64d652c · 2026-12-02 13:26 · C170-H1(백엔드 build:safe 13:08 · 적재 0 reload · 프론트 build:safe 13:22) → C170-DDL-1 · DDL-2 → C170-H2(적재 0 reload · 확인 = C170 결과 줄) · 그 전 a13892b9 · 2026-11-30 08:0x · C169-H1(백엔드 build:safe · 적재 0 restart --update-env · 프론트 변경 0 · 확인 = C169-H1 결과 줄) · 그 전 4f5712bc · 2026-11-27 18:58 · C167-H1(백엔드 build:safe · 적재 0 reload · 프론트 build:safe 19:58 · 확인 = C167-H1 결과 줄) · 그 전 37bd34cc · 2026-11-27 16:39 · C168-H1(백엔드 build:safe · 적재 0 reload · 프론트 변경 0 · 확인 = C168-H1 결과 줄) · 그 전 178cb853 · 1127 C166-H1(원장 C166 결과 줄) · 그 전 2871b0cc · 2026-11-26 19:26 · C165-H1(프론트 build:safe 19:25:58 · 백엔드 build:safe 와 pm2 reload 도 실행됨 = 백엔드 실행 코드 변경 0 이라 C165 에는 필요 없던 단계 · 적재 0 확인 한 줄 없이 단독 reload · 확인 = C165-H1 결과 줄) · 그 전 97be7612 · 2026-11-26 15:21 · 프론트 build:safe 만 반영(백엔드 실행 코드 변경 0 = 바뀐 백엔드 파일은 시험 하나 · tsconfig exclude 라 dist 무관 · 재시작 안 함 · 확인 = HEAD 97be7612 · frontend dist/index.html 15:21 · restarts 2 그대로 · uptime 2h) · 그 전 42b44a54 · 2026-11-26 12:29 · C164-H2(백엔드 · 프론트 build:safe · 적재 0 한 줄 → pm2 restart --update-env · 확인 = C164-H2 결과 줄) · 그 전 e6c10867 · 2026-11-26 08:03 · C164-H1(백엔드 build:safe · 프론트 변경 0 · 적재 0 한 줄 → pm2 reload · 확인 = C164-H1 결과 줄) · 그 전 17367a73 · 2026-11-25 23:01 · C163-H1(백엔드 · 프론트 build:safe · pm2 reload · 함께 나간 커밋 = fb0f42ea 약관 개정 + 로그인 안내 창 · 확인 = C163-H1 결과 줄) · 그 전 6c8e4f76 · 2026-11-25 19:28 · C162-H2(백엔드 build:safe · 프론트 변경 0 · 적재 0 한 줄 → pm2 reload · 확인 = C162-H2 결과 줄) · 그 전 8c920ec3 · 2026-11-25 15:45 · C162-H1(백엔드 · 프론트 build:safe · 적재 0 한 줄 → pm2 reload · 확인 = C162-H1 결과 줄) · 그 전 1b0b3b14 · 2026-11-25 13:1x · C161-H1(백엔드 · 프론트 build:safe · ENV-1 · pm2 restart targetup-backend --update-env · 확인 = C161-H1 결과 줄) · 그 사이 81028acd 까지 = 11-15 ~ 11-24 다른 카드 배포(이 줄에 안 적힘 · 1125 배포 직전 서버 HEAD 81028acd 실측) · 그 전 a7426275 · 2026-11-14 20:41 · 로그인 화면 서버 점검 안내 창(프론트 build:safe 만 · 백엔드 빌드 · 재시작 0 = 백엔드 dist 는 38c3671f 판 그대로 · https://hanjul.ai/login 에서 안내 창 확인 · 11-15 01:00 뒤 저절로 사라짐) · **★1114 21:50 ~ 22:15 장비 전환 = 이 판이 새 장비(58.227.193.62 = i7-10700 · 옛 .57 장비)에서 돈다**(마지막 복사가 앱 폴더 · 볼륨을 통째로 옮김 · 해시 대조 · 전환 뒤 HEAD a7426275 · C133 표 셋 · `last_state_cursor_on` 있음 · pm2 resurrect 22:11:47 online 5 · 재시작 횟수는 새 pm2 데몬이라 0 부터 · 백엔드 에러 로그 새 종류 0 · 옛 장비 = 58.227.193.57 보관 · 기록 = 미러 런북 §11 1114 줄) · 그 전 38c3671f · 2026-11-14 19:30 · C133 배포 A + B(백엔드 · 프론트 · 단계 ENV 전부 비운 채) · 백엔드 build:safe 19:26:31(「[verify-dist] 통과 — .js 876개 문법 · 두 판 3504개 파일 일치」 · app.js 62299 bytes) · 프론트 build:safe(lazy 청크 55건 실존 · 비literal 동적 import 0 · 빌드 성공) · 적재 0건 한 줄(loading=0) → pm2 restart targetup-backend --update-env(원장 restart-env) · pm2 describe = online · uptime 94s · restarts 51 · unstable restarts 0 · script path dist/app.js · dist grep 「function 이름(」 = claimIntro · runProductSignalPass · snapshotBenchmarks · parseActivationCaps · v3FeaturesFor 각 1 · 기동 로그 19:30:01 「[product-signal] 워커 시작」 · 「[benchmark] 워커 시작」 각 한 줄 · 에러 로그 재시작 뒤 = 19:31:02 「[JourneyExecutor] 적재 중 표식 정리 실패 campaign=998900e1…」(재시작 전 17:36 부터 5분마다 같은 줄 = 새 종류 아님 · B-1114-1 · C129-S1) + 합성 데이터 안내 한 줄 · 장비 = 전환 전 .62(설계서 §14 전제 「서버 전환 끝」은 Harold 1114 「배포 시작하자」로 .62 에 진행 · 미러 실행 원장 §8-1 R4 = 마지막 복사가 앱 폴더 · PG 볼륨을 통째로 옮김 → 전환 밤 대조 = HEAD 38c3671f + 새 표 셋 user_intro_acks · product_signal_daily · benchmark_company_daily) · 커밋 자족 = 로컬 사본(미커밋 45파일 되돌림 = HEAD 해시 45 일치 · 미추적 31 삭제)에서 tsc 0 · 0 · 파일 하나 빼는 변이 빨간불 · 그 전 5b7c709d · 2026-11-13 09:12 · C131(백엔드) · C132(백엔드 · 프론트) · 이 판에 C130 f3623b12 포함 · 백엔드 build:safe(「[verify-dist] 통과 — .js 871개 문법 · 두 판 3484개 파일 일치」) · 프론트 build:safe(lazy 청크 55건 실존 · 비literal 동적 import 0 · 빌드 성공) · 적재 0건 한 줄(loading=0) → pm2 restart targetup-backend --update-env(원장 restart-env) · pm2 describe = online · uptime 2m · restarts 50 · unstable restarts 0 · 에러 로그 재시작 뒤 = 09:12:29 합성 데이터 안내 한 줄뿐(08:32 「Query execution was interrupted」 두 줄 = 재시작 전 옛 프로세스 · C131-DDL-1 실행 구간 안 · 원인 미검증) · dist grep 10줄 기대값 전부 일치(아래 C130-H1 · C131-H1 · C132-H1) · 에러 로그 [queue-scan-guard] 0줄 · 그 전 f3623b12 · 2026-11-13 오전 · C130(Harold 직접 · 서버 출력 이 원장에 없음 · 확인은 이 판에서) · 그 전 ddbea40c · 2026-11-12 00:08:47 · C129(백엔드 · 프론트는 다시 빌드만 · DDL C129-DDL-1 은 재시작 뒤 실행) · 그 전 1a3fbdbf · 2026-11-11 17:55:29 · C126 · C128(백엔드) · 그 전 d8b5367d · 2026-11-11 16:42:27 · C127(프론트 16:42 · 백엔드 재빌드 16:40) · 그 전 0c955aab · 2026-11-11 13:55:40 · C125(대행발송 늦은 보고 대기 해제 · 이 판에 C123 5ed096e5 · C124 ede69d59 코드 포함) · 백엔드 build:safe 13:19:18(「두 번째 빌드(대조용)」 → 「[verify-dist] 통과 — .js 868개 문법 · 두 판 3472개 파일 일치」 → swap · app.js 61011 bytes) · 프론트 build:safe(lazy 청크 55건 실존 · 비literal 동적 import 0 · 성공) · 적재 0건 한 줄(loading=0) → pm2 reload · pm2.log 13:55:40 exited(code 0 · SIGINT) → starting → online · status online · uptime 2m · restarts 45 · script path dist/app.js · unstable restarts 0 · dist grep recoverAgencySpamErrors = utils/agency-send-worker.js 2 · routes/spam-filter.js 1 · 에러 로그 13:20 ~ 13:59 = 13:56:42 합성 데이터 안내 한 줄뿐(끼움 13:19 → 재시작 13:55 사이 36분 포함) · 메모리 = 재시작 2분 307.6MB · pm2.log(0422 부터 전부) 「exceeds」 41줄 중 마지막 = 1110 18:03:49(dist 전환 뒤 0건 · 단 끊기지 않고 돈 구간은 길어야 4시간 안팎 = 하룻밤 뒤 메모리 미검증) · 그 전 = 1111 08:38:07 다시 빌드한 판(1110 22:46 깨진 판 복구 · C124 경위 · HEAD 5ed096e5) · 그 전 23ede51c · 2026-11-10 19:12:58 · C122 2차(묶음 트랜잭션 · 직접입력 9,999 · 여정 %변수%) · 백엔드 build:safe(dist/utils/queue-load-tx.js 19:11:40 · app.js 19:11:44) · 프론트 build:safe(index.html 19:12:57) · pm2 재시작 19:12:58(pm2.log Stopping → online · 「exceeds」 줄 0) · 재시작 뒤 에러 로그 0줄 · 그 전 3f5f21ce · 2026-11-10 18:37 · 메모리 처방 = 운영 백엔드 dist 실행(ecosystem script dist/app.js) · 백엔드 build:safe 18:37:02(dist/app.js 61,011 바이트) · 적재 0건 확인 한 줄 → pm2 delete targetup-backend · pm2 start ../../ecosystem.config.js --only targetup-backend · pm2 save(새 id 5) · 확인 = script path …/backend/dist/app.js · restarts 0 · 기동 18:37:54 배너 · RSS 기동 1분 291,788KB(전 42분 1,728,732KB) · kill_timeout 들어옴 · 환경 변수 이름 대조 = 빠진 것 GEMINI_API_KEY · GEMINI_IMAGE_MODEL 은 .env 2줄 있음(dotenv) · 나머지 = pm2 내부 칸 · 기동 뒤 오류 0 · 그 전 d7a97ce5 · 2026-11-10 · 백엔드 build:safe · pm2 reload(Harold · 원장 요구는 restart-env 였으나 reload 로 실행 · C121 새 ENV 는 아직 안 넣음 · 다른 카드 ENV 항목은 그대로 대기) · 서버 확인 = src grep pushRealismOnline 2 · online · unstable 0 · 13:09:26 워커 시작 「키 2개 · 자사몰 키 0개」 · 재기동 뒤 에러 로그 0줄(마지막 줄 11:42) · DDL 0 · ENV 0 · 그 전 b44a9cf8 = 1110 프론트 build:safe(dist 07:18:29 · Harold 화면 확인 넷 정상) · 그날 아침 reload 도 실행됨(pm2 로그 07:18:47 워커 시작 · 옛 줄 「reload 실행 여부 미확인」 정정) · 그 전 1e2505c1
- 이번 창 확인 출력: (없음)
- 마지막 해시 대조: 2026-10-28 08:27 · 같음(운영 6c12ee8b = t_tpl_closed 6c12ee8b · 덤프 + §2 DDL-1 · DDL-3 · 그 전 07:43 덤프만 043ff07c 같음 · test:pg 1파일 15건 통과)
- 덤프: 2026-10-27 21:55 서버 파일 · server_version 15.15 · datcollate en_US.utf8 · TimeZone Etc/UTC · 머리 SELECT 2026-10-28 07:42

## §0 카드

| 카드 | 커밋 |
|---|---|
| C70 | db9f8c36 |
| C71 | 0a4955fd |
| C72 | 0a4955fd |
| C73 | 00e093bf |
| C74 | 00e093bf |
| C75 | 00e093bf |
| C76 | 00e093bf |
| C77 | c7879512 |
| C78 | 8ee58bd7 |
| C79 | 35966174 |
| C80 | 35966174 |
| C81 | ec8b59d4 |
| C82 | 5264fa99 |
| C83 | 18cc05e2 |
| C84 | bb719adf |
| C85 | bb719adf |
| C86 | 33b7cdde |
| C87 | 33b7cdde |
| C88 | 3d5e09ef |
| C89 | d6e05ff5 |
| C90 | d6e05ff5 |
| C91 | 0b4562da |
| C92 | bec5d5d5 |
| C93 | bec5d5d5 |
| C94 | 8372eb16 |
| C95 | 450b5295 |
| C96 | 33f049c2 |
| C98 | 3af58654 |
| C99 | 14819363 |
| C102 | d7e3061f |
| C101 | cae2cd7c |
| C103 | c5ebdd86 |
| C104 | 67d7b5d3 |
| C105 | 11893902 |
| C106 | 11893902 |
| C107 | 11893902 |
| C108 | dd446c5d |
| C109 | c7b4ff35 |
| C110 | 4ffe7988 |
| C111 | 6d04f394 |
| C112 | 4ffe7988 |
| C113 | 4ffe7988 |
| C114 | b374ed44 |
| C116 | ca7c99cd · c70830be |
| C117 | da9baa11 |
| C118 | 5fc2d527 · b05a4dca · a06e041b |
| C119 | f0e7ea30 |
| C120 | b44a9cf8 |
| C121 | d7a97ce5 |
| C122 | 3f5f21ce · 23ede51c |
| C123 | 5ed096e5 |
| C124 | ede69d59 |
| C125 | 0c955aab |
| C126 | 1a3fbdbf |
| C127 | d8b5367d |
| C128 | 1a3fbdbf |
| C129 | ddbea40c |
| C130 | f3623b12 |
| C131 | c5b199d7 |
| C132 | 5b7c709d |
| C133 | 38c3671f · b5be4904 |
| C134 | f01c711f |
| C135 | 03e5d935 |
| C136 | 50b50da1 · 35cdad33 |
| C137 | 7e186fd7 |
| C138 | beb01e0e |
| C139 | 9f3470e7 |
| C140 | e3ecc4b9 |
| C141 | e549b318 |
| C142 | 7d8bb591 |
| C143 | 1f59f662 |
| C144 | 8bfd3637 |
| C145 | 2cee9d79 |
| C146 | 092c4c57 |
| C147 | b819fbed |
| C148 | 미커밋 |
| C149 | 4a72664b |
| C150 | adb43a01 · 72894edb |
| C151 | 72894edb |
| C152 | 33cd446b · 2dfc5f35 |
| C153 | 50656ca2 |
| C154 | 80ecc433 |
| C155 | 80ecc433 |
| C156 | 80ecc433 |
| C157 | 80ecc433 |
| C158 | 80ecc433 |
| C159 | c265eea3 |
| C160 | 23f66e0f |
| C161 | 1b0b3b14 |
| C162 | 8c920ec3 · 6c8e4f76 |
| C163 | 17367a73 |
| C164 | e6c10867 · 42b44a54 · 97be7612 |
| C165 | 2871b0cc |
| C166 | 178cb853 |
| C167 | 4f5712bc |
| C168 | 37bd34cc |
| C169 | a13892b9 |
| C170 | f64d652c |
| C171 | fe6308e3 |
| C172 | 미커밋 |
| C173 | 미커밋 |
| C174 | 82419526 |
| C175 | d8ab02ab · fc4418d0 |
| C176 | ce052991 |
| C178 | 1129828c · 3eb8036f |
| C179 | a785565b |
| C180 | a903943f |
| C181 | 50683bd7 |
| C182 | cc1cb7c0 · d2354863 · a1f05b29 · 4ce23f7d |
| C183 | 0a1f97cd · e0bf63cb |
| C184 | e155dfc3 |
| C185 | 0b9ff1de |
| C186 | 0aa1f2b0 |
| C187 | 0aa1f2b0 |
| C188 | 3c024aee |
| C189 | 3c024aee |
| C190 | 3c024aee |
| C191 | 3c024aee |
| C192 | 21a39509 · 45a1c63f |
| C193 | b18d497a |
| C195 | 1a7a8c38 |
| C196 | 5b2fd69e |
| C197 | 69ee3548 |
| C198 | 미커밋 |
| C199 | 69ee3548 |
| C200 | 미커밋 |
| C201 | 69ee3548 |
| C202 | 69ee3548 |
| C203 | 미커밋 |
| C204 | 미커밋 |
| C205 | 93b3a760 |
| C206 | 미커밋 |
| C207 | cfef81fb |
| C208 | 74b5c30c |
| C209 | e56bfa9d |
| C210 | 94cc4ff2 |
| C211 | 5f06da0b |
| C212 | 3696bfd3 |
| C213 | 6b114f77 |
| C214 | 75ec66ff |
| C215 | a2a08532 |
| C216 | 4b278c28 |
| C217 | 3135cbce |
| C218 | 98696986 |
| C220 | 89cb650a |
| C221 | c52131eb |
| C222 | 2bd01d19 |
| C223 | 89c9bfd0 |
| C224 | 3921e878 |
| C225 | f6723e48 |
| C226 | 91e00231 |
| C227 | 4ae65b42 |
| C228 | 62ab9123 |
| C229 | 미커밋 |

## §1 대기

### C71-S5 · 분류코드 몰 · 섞인 회사 수(사전 실측)
- 카드: C71
- 단계: 사전
- 선행: 없음
- 기대: 섞인 회사 수 0(0 이 아니면 ENV-3 전에 그 회사의 몰 코드를 정한다 · 고객사 확인 뒤 DML)
- 확인: 결과 표 그대로(SQL 원문 = 그 창에서 · SCHEMA.md 대상 절 대조 뒤)
- 결과: 1027 밤 Harold 실행 · 분류코드 몰 있는 회사 1(19c59d0c · woocommerce active · coded 4 · plain 0) · 섞인 회사 0 → ENV-3 선행 충족

### C71-S10 · 전달 status CHECK 제약(사전 실측)
- 카드: C71
- 단계: 사전
- 기대: superseded 를 받는가(pg_constraint 정의 한 줄)
- 확인: 정의 출력
- 결과: 1027 밤 Harold 실행 · 제약 3(pkey · company_id fkey · (company_id, source, idempotency_key) unique) · CHECK 0 · status = character varying(20) → superseded(10자) 받음

### C71-S15 · 7일 넘은 미처리 전달(사전 실측)
- 카드: C71
- 단계: 사전
- 기대: 수 · source · 가장 오래된 시각 · 0 이 아니면 배포 전 그 행을 하나씩 판정(되돌림 위험이면 superseded DML · Harold)
- 확인: 결과 표
- 결과: 1027 밤 Harold 실행 · 7일 넘은 미처리 전달(received · failed 재시도 3 미만 · oauth_state 제외) 0행 → 배포 직후 처음 재생될 옛 행 없음 · 판정 DML 없음

### PGT-DUMP · 운영 schema-only 덤프 3명령(실 PG 시험층 첫 덤프)
- 카드: C72
- 단계: 사전
- 선행: 첫 판 준비 여부에 따라 C71 코드 앞(준비됨) 또는 그 창 끝(준비 전) · 설계서 §4
- 기대: ① 서버 root 셸 docker exec -i 덤프 → 서버 파일 ② 같은 셸 SCHEMA_META_SQL 한 번 ③ 노트북 scp → %USERPROFILE%\.hanjul-pgtest\schema.sql(★1028 B-1028-4 · 옛 %LOCALAPPDATA% 자리는 앱 가상화로 두 벌)
- 백업: 해당 없음(읽기)
- 확인: 머리 SELECT 출력 → schema.meta.json · test:pg 시작 줄 「마지막 해시 대조 = 같음」
- 결과: 1028 · ① 서버 파일 477,334바이트(15.15) · ② 해시 043ff07c(정규화 뒤) · ③ scp → 꾸러미 폴더(설계서 §2-5) · test:pg 첫 판 1파일 15건 통과 · 해시 대조 같음 · 남은 일 = 서버 ~/pgtest-schema.sql · ~/pgtest-fp-lines.txt 지우기

### C71-DDL-1-FILL · consent_source_at 채우기(consent_at 에서)
- 카드: C71
- 단계: DML
- 선행: C71-DDL-1 · S6 결과
- 의미 바꿈: 예(비교 기준 시각을 채움)
- 기대: 행 수를 먼저 세고 회사별로 나눠 SET lock_timeout 아래
- 백업: 그 표 pg_dump -t customer_stores(값을 바꾸는 DML · 설계서 D5)
- 확인: 채운 뒤 NULL 아닌 수 = consent_at 있는 수
- 결과: 1028 앞 실측(S6) · 회사 19c59d0c 하나 · 몰 4(렌즈고고 · 일본이모 · 이로이로도쿄 · 렌즈007) · consent_at 있는 행 439,187 · 시계 있는 행 2(DDL-1 뒤 새 쓰기) · 표 590,384행 167 MB · 회사 하나라 한 문장 = 회사별 한 번 · **1028 08:39 실행** · 백업 backups/pre_c71_dml_20261028_0839.sql.gz(42,850,166바이트 · 끝 표식 1 · customer_stores + cdp_events) · UPDATE 439184 · 뒤 fill_left 0 · Codex 2R approve

```sql dml:C71-DDL-1-FILL
SET lock_timeout = '3s';
UPDATE customer_stores
   SET consent_source_at = consent_at
 WHERE company_id = '19c59d0c-77d3-4e52-9ceb-9a47a3c37e49'::uuid
   AND consent_source_at IS NULL
   AND consent_at IS NOT NULL;
```

### C71-DML-1 · 결제 전 purchase 6,064건 → order_placed
- 카드: C71
- 단계: DML
- 선행: C71 코드 배포 확인 · 앞 S1
- 의미 바꿈: 예
- 기대: 술어 P_unpaid 행만 · renamed_from = purchase · created_at 그대로 · 뒤 S1 = P_unpaid 0
- 백업: 그 표 pg_dump -t cdp_events(값을 바꾸는 DML · 설계서 D5)
- 확인: 앞뒤 S1
- 결과: 1028 앞 실측 · P_unpaid 6,116(woocommerce pending 4,428 · cancelled 1,425 · refunded 261 · cafe24 refunded 1 · cancelled 1 · 6,064 는 90일 창 · 이 술어는 0610 부터) · 표 50,712행 72 MB · **1028 08:39 실행**(같은 백업 파일) · UPDATE 6116 · 뒤 renamed 6116 · Codex 1R 지적 없음

```sql dml:C71-DML-1
SET lock_timeout = '3s';
UPDATE cdp_events
   SET event_name = 'order_placed',
       properties = properties || '{"renamed_from": "purchase"}'::jsonb
 WHERE event_name = 'purchase'
   AND NOT (properties ? 'revenue_applied')
   AND NOT (properties ? 'revenue_reversed')
   AND COALESCE(properties->>'status', '') NOT IN ('completed', 'paid')
   AND created_at >= '2026-06-10 00:00:00+09';
```

### C71-S9 · 주문당 purchase 중복 수
- 카드: C71
- 단계: 사후
- 선행: C71-DML-1
- 기대: 0(0 이어야 IDX-1)
- 결과: 1028 08:39 · **832 주문에 purchase 2행 이상** → IDX-1 건너뜀(명령 안 \if) · 중복 정리 방법은 다음 과제(지금 코드는 주문당 한 행으로 찾아 쓰므로 새 중복은 안 생기는 설계 · 옛 중복의 출처 · 매출 이중 집계 여부 미검증)

### C71-IDX-1 · 주문당 purchase 1행 부분 유일 색인
- 카드: C71
- 단계: 사후
- 선행: C71-S9 = 0
- 의미 바꿈: 예(같은 주문 purchase 두 번째 = 23505)
- 백업: 정기 백업으로 갈음(색인 추가 · 설계서 D5)
- 확인: pg_indexes 정의 한 줄 + SCHEMA_META_SQL 해시
- 되돌리기: DROP INDEX CONCURRENTLY uq_cdp_events_purchase_order(만들다 끊겨 INVALID 로 남아도 같은 문장)
- 결과:

```sql ddl:C71-IDX-1
CREATE UNIQUE INDEX CONCURRENTLY uq_cdp_events_purchase_order ON cdp_events (company_id, source, (properties->>'order_id')) WHERE event_name = 'purchase';
```

### C71-ENV-3 · MALL_CONSENT_ENFORCE_COMPANY_IDS 없앰(미설정 = *)
- 카드: C71
- 단계: ENV
- 선행: C71-S5 섞인 회사 0
- 의미 바꿈: 예(미설정 = 전 회사 · 끄기 = off)
- 확인: 프로세스 env 에 그 이름 없음(재시작 = restart --update-env)
- 결과: 1028 사전 확인 · packages/backend/.env 에 그 줄 1 · pm2 env 에는 없음(dotenv 가 부팅 때 .env 를 읽음) → 코드 배포 재시작 전에 .env 줄을 지우면 그 재시작 한 번으로 닫힘(값은 지우기 직전 출력으로 남김) · **1028 08:3x 닫힘** · 지우기 전 값 = 19c59d0c-77d3-4e52-9ceb-9a47a3c37e49(S5 의 분류코드 회사 하나 = 지금 실효 변화 0 · 앞으로 분류코드 회사는 기본 적용) · left=0 · restart --update-env · online uptime 15s · 되돌리기 = 그 줄을 .env 에 다시 넣고 restart --update-env

### C73-S3 · active 인데 connected_at NULL 인 카페24 · 아임웹 · 네이버 행(사전 실측)
- 카드: C73
- 단계: 사전
- 선행: 없음
- 기대: 0(0 이 아니면 그 행만 DML-3 connected_at = updated_at · K6 수신 자격 조각이 connected_at NULL 행의 웹훅을 뺀다)
- 확인: 결과 표(provider · 행 수 · id 목록)
- 결과: 1028 Harold 실행 · 0행(cafe24 · imweb · naver_smart_store) → DML-3 없음

### C73-S16 · SDK v0.3.5 요청 수(사전 실측 · M25)
- 카드: C73
- 단계: 사전
- 선행: 없음
- 기대: 최근 30일 nginx 접근 로그에서 /sdk/v0.3.5/ · /api/cdp/sdk/v0.3.5/ 요청 수와 Referer 호스트(0 이면 SERVED_SDK_VERSIONS 에서 v0.3.5 를 빼는 다음 배포)
- 확인: 수 · 호스트 목록
- 결과: 1028 Harold 실행 · 남은 접근 로그 전부(access.log*) 0건 → 다음 배포에서 v0.3.5 닫음

### C73-ENV-0 · PUBLIC_BASE_URL 값(사전 확인 · M24 확정 화면 주소)
- 카드: C73
- 단계: ENV
- 선행: 없음
- 기대: 비었거나 https://hanjul.ai(몰 승인 콜백이 로그인된 화면 /oauth-confirm 으로 돌려보내는 주소 · 다른 값이면 확정 화면에 못 닿는다)
- 확인: 그 한 줄 출력(비밀 값 아님)
- 결과: 1028 Harold 실행 · spawn 없음 · .env 비어 있음 → 기본값(https://hanjul.ai) · 그대로

### C73-ENV-1 · CDP_PLUGIN_KEY_SECRET(우커머스 플러그인 키 비밀 · K8)
- 카드: C73
- 단계: ENV
- 선행: 코드 배포
- 의미 바꿈: 예(없으면 플러그인 키 발급 503 · 플러그인 회원 토큰 0)
- 기대: 32자 이상 · JWT_SECRET 과 다른 값(값 = Harold 생성 · 출력 0)
- 확인: 길이만 출력 · restart --update-env 뒤 플러그인 키 발급 200
- 결과: 1028 Harold 실행 · 서버 openssl 64자 · .env 백업 .env.bak-1028 · reload --update-env(online · restarts 12) · 백업 = 비밀번호 관리자 메모(gpg 백업 파일은 백업 키 암호 불일치로 복호 시험 실패 · 서버 ~/backups/keys/cdp-keys-1028.env.gpg 는 남음) · 플러그인 키 발급 200 = 실측 대기

### C73-ENV-2 · CDP_SECRET_BOX_KEY(몰 연동 자격 암호화 키 · K8)
- 카드: C73
- 단계: ENV
- 선행: 코드 배포(읽기 이중 판이 먼저 돈다)
- 의미 바꿈: 예(넣은 뒤 새로 쓰는 자격 = 암호문 · 그 뒤로는 secret-box 없는 판으로 코드를 되돌리지 않는다 · 키를 지우지 않는다)
- 기대: 32바이트(hex 64자 또는 base64) · 같은 날 키 백업 · 복호 시험(백업 키 당일 복호 규칙)
- 확인: 부팅 로그에 「CDP_SECRET_BOX_KEY 없음」 경고 0
- 결과: 1028 Harold 실행 · 같은 명령으로 64자(hex) 넣음 · reload 뒤 부팅 경고 0(남은 경고 1줄 = 19:58:06 코드 배포 부팅 · 키 넣기 19:59 전) · 키 백업 = 비밀번호 관리자(Harold 저장 확인)

### C73-S8 · 자체호스팅 회사별 sdk 연결 수 · 브라우저 SDK identify 사용 여부(사후 실측 · Codex R4 #1)
- 카드: C73
- 단계: 사후
- 선행: C73-DDL-4
- 기대: 회사별 source = 'sdk' 연결 수 · server_verified_at 있는 수 · 그 회사가 브라우저 SDK 로 identify 를 부른 적이 있는가(고객사 확인). 브라우저 identify 를 쓴 적 없는 회사 = 그 회사의 sdk 연결 전부가 서버 비밀키 호출이 만든 것 → 그 회사만 server_verified_at 을 채우는 DML(회사 id 조건 · 고객사 확인 뒤 · SQL 원문은 그 창에서) · 쓴 적 있는 회사 = 채우지 않음(옛 브라우저 연결은 근거가 아니다 · 새로 만드는 연결부터 확인)
- 확인: 결과 표
- 결과: 1028 20:1x Harold 실행 · sdk 연결 = 테스트계정 한 곳 2,077 · verified 0(배포 직후 정상) · 고객사 0곳 → 채우는 DML 없음

### C73-DML-2 · 몰 연동 자격 다시 쓰기(암호문 · K8)
- 카드: C73
- 단계: DML
- 선행: C73-ENV-2 · C73-DDL-2 · 백업
- 의미 바꿈: 예(평문 → 암호문 · 되돌림 = 같은 스크립트 --reverse)
- 기대: packages/backend 에서 npx ts-node scripts/seal-integration-secrets.ts · 실패 0 · 건너뜀 0(건너뜀이 있으면 다시)
- 백업: 그 표 pg_dump -t company_integrations
- 확인: 출력 한 줄(행 · 바꿈 · 건너뜀 · 실패) · 다시 돌리면 바꿈 0
- 결과: 1028 20:06 Harold 실행 · 백업 ~/backups/dml/company_integrations-1028-before-seal.sql.gz(600 · 4,574바이트) · 1차 행 11 · 바꿈 11 · 건너뜀 0 · 실패 0 → 2차 바꿈 0 · 이 뒤 코드 되돌림 = --reverse 먼저(되돌림 최저판)

### C74-Q-D3 · 직접 발송 상태 값 분포(사전 실측 · K8 사람이 보낸 발송)
- 카드: C74
- 단계: 사전
- 선행: 없음
- 기대: 완료 상태 값이 'completed' 인가(코드 `utils/human-sent-messages.ts` 91 이 그 값만 읽는다 · 다른 값이 크면 그 값을 더하는 코드 수정 뒤 배포)
- 확인: 결과 표 그대로 · SQL = `SELECT status, COUNT(*) FROM campaigns WHERE send_type = 'direct' AND created_at >= NOW() - INTERVAL '180 days' GROUP BY 1 ORDER BY 2 DESC;`
- 결과: 1028 Harold 실행 · completed 30,140 · cancelled 368 · scheduled 32 · failed 27 → 완료 값 = completed 확정 · 코드 수정 0

### C74-ENV-1 · TRAINING_HMAC_SECRET 이 백엔드 프로세스 env 에 있는가(사전 확인 · K15 · V19)
- 카드: C74
- 단계: 사전
- 선행: 없음
- 기대: 있음 1 = 코드 기본값 줄(`utils/training-logger.ts` 26) 삭제 · 키 없으면 시작 거부로 바꾸는 코드 수정(다음 배포) / 없음 0 = 키 교체 = 재해시 이관 스크립트와 한 묶음(설계서 §3 ENV-1)
- 확인: 개수만(값은 찍지 않는다 · 명령 = 그 창에서 실행 위치와 함께 한 줄)
- 결과: 1028 Harold 실행 · spawn_env=0 · dotenv_len=64(packages/backend/.env) → 키 있음 · 운영은 코드 기본값을 안 쓴다 · 다음 배포 = 기본값 줄 삭제 + 키 없으면 시작 거부(재해시 이관 불필요)

### C74-DML-1 · 학습 원장 렌더본 행 정리(여정 · 알림톡 · K10-4)
- 카드: C74
- 단계: DML
- 선행: C74 코드 배포(K10-1 = 템플릿 원문 적재) · --before = 그 배포 시각(그 뒤 템플릿 원문 행은 지우지 않는다)
- 의미 바꿈: 예(지운 행 = 스크립트가 지우기 전에 홈 폴더 jsonl 파일로 남김 · 권한 600)
- 기대: packages/backend 에서 npx ts-node scripts/purge-rendered-training-rows.ts --before=<배포 시각 ISO> = 건수 출력(읽기만) → Harold 확인 → 같은 명령 + --apply --expect=<그 건수>
- 백업: 스크립트 jsonl(지울 행 전부) · 다시 센 수 ≠ expect 면 중단 · 지운 수 ≠ 센 수면 롤백
- 확인: 출력 「N건 지움 · 백업 = 파일」 · 다시 점검하면 0건
- 결과: 1028 20:12 Harold 실행 · 기준 = 코드 배포 부팅 19:58:06 KST · 점검 = 출처 캠페인 139 · 97건(LMS 16 · KAKAO 81) → --apply --expect=97 = 97건 지움 · 백업 ~/purge-rendered-training-2026-10-28T11-12-36-686Z.jsonl · 스크립트가 끝에 MySQL 연결을 안 닫아 종료하지 않음(Ctrl+C · 결과 무관 · 다음 배포에 process.exit 추가 = 추가 과제)

### C76-G1 · 싱크에이전트 1.7.3 을 서버에 올리지 않는다(엠티 개별 전달 · 다른 회사 영향 0)
- 카드: C76
- 단계: 출고
- 선행: 없음(서버 P3 코드는 백엔드 배포로 나간다 · 에이전트보다 먼저 나가도 무해 · DDL 0 · ENV 0)
- 기대: `npm run upload:releases` · 슈퍼관리자 릴리즈 등록 · `npm run upload:agents`(`build:tiers:deploy`) 셋 다 하지 않는다 · `CURRENT_AGENT_VERSION` 1.7.2 그대로 · 엠티 zip = VM 재검증(Harold 승인) 뒤 개별 전달
- 확인: 배포 창 SQL `SELECT version, tier, is_active FROM sync_releases WHERE is_active ORDER BY released_at DESC LIMIT 5;` 에 1.7.3 없음
- 결과:

### C77-ENV-1 · INTERNAL_TEST_COMPANY_IDS(사내 시험 회사 운영 경보 제외 · B-1028-3)
- 카드: C77
- 단계: ENV
- 선행: 코드 배포
- 의미 바꿈: 예(목록의 회사 일 = 운영 경보 문자 0 · 로그 「사내 회사 경보 생략」 한 줄만 · 비어 있으면 시연 회사만 = 지금 동작)
- 기대: 쉼표로 이은 회사 uuid · 테스트계정 a0990249-3550-4baa-92ca-32e45b185e83 (그 밖 사내 회사 = Harold 확인 뒤 더함) · 비밀값 아님
- 확인: restart --update-env 뒤 프로세스 env 에 그 이름이 있는가(값 길이만) · 다음 테스트계정 경보가 문자 대신 로그 한 줄로 남는가

### C79-DDL-1 · continuous_operators.voice_form(목소리 꼴 칸 결정 · B-1029-3)
- 카드: C79
- 단계: DDL
- 선행: 코드 배포
- 의미 바꿈: 아니오(칸 추가 · 넣기 전 = 결정이 있는 자동마케팅 등록 · 승인만 「DB 마이그레이션 필요」 · 기존 등록 · 회차 그대로)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'continuous_operators' AND column_name = 'voice_form';
- 확인: voice_form · jsonb 한 줄
- 결과: 1029 Harold 실행(백엔드 · 프론트 배포 뒤) · SET · ALTER TABLE · voice_form | jsonb 1 row

> C79-DDL-1 · 자동마케팅 목소리 꼴 칸 결정 칸(배포 뒤 · 넓힘 · 되돌리기 = 남겨도 무해)

```sql ddl:C79-DDL-1
SET lock_timeout = '3s';
ALTER TABLE continuous_operators ADD COLUMN IF NOT EXISTS voice_form jsonb NULL;
```

### C80-G1 · 싱크에이전트 1.7.4(Node 24.22.1 · 마법사 이 PC 전용)를 서버에 올리지 않는다(엠티 개별 전달 · 다른 회사 영향 0)
- 카드: C80
- 단계: 출고
- 선행: 없음(서버 코드 변경 0 · 바뀐 백엔드 파일 = 계약 시험 root-ledger.test.ts 한 개 · DDL 0 · ENV 0)
- 기대: C76-G1 과 같다 — `npm run upload:releases` · 슈퍼관리자 릴리즈 등록 · `npm run upload:agents`(`build:tiers:deploy`) 셋 다 하지 않는다 · `CURRENT_AGENT_VERSION` 1.7.2 · 서버 룰표 `agent-build-tiers.ts` modern `node: 20` 그대로(서버가 내주는 1.7.2 를 설명 · Node 24 판을 서버에 올리는 날 같은 배포에 24 로) · 엠티 zip(`Downloads\엠티콜렉션_SyncAgent_v1.7.4\`) = VM 재검증(Harold 승인) 뒤 개별 전달 · 1.7.3 폴더는 보내지 않는다
- 확인: 배포 창 SQL `SELECT version, tier, is_active FROM sync_releases WHERE is_active ORDER BY released_at DESC LIMIT 5;` 에 1.7.3 · 1.7.4 없음
- 결과:

### C81-G1 · 싱크에이전트 1.7.5(Oracle · PG 표준 날짜 칸 하루 당김 정정)를 서버에 올리지 않는다(엠티 개별 전달 · 다른 회사 영향 0)
- 카드: C81
- 단계: 출고
- 선행: 없음(서버 코드 변경 0 · 바뀐 파일 = sync-agent 만 · DDL 0 · ENV 0)
- 기대: C80-G1 과 같다 — `npm run upload:releases` · 슈퍼관리자 릴리즈 등록 · `npm run upload:agents`(`build:tiers:deploy`) 셋 다 하지 않는다 · `CURRENT_AGENT_VERSION` 1.7.2 그대로 · 엠티 전달본 = `Downloads\엠티콜렉션_SyncAgent_v1.7.5\`(zip sha256 `494d081d3467ed88ed7bbc312dfd8ce19b04326a10ae44cc17777b4bbc5ab58c` · 안내서 PDF 11쪽) · 1.7.4 · 1.7.3 폴더는 보내지 않는다(1.7.4 = 날짜 결함)
- 확인: 배포 창 SQL `SELECT version, tier, is_active FROM sync_releases WHERE is_active ORDER BY released_at DESC LIMIT 5;` 에 1.7.3 · 1.7.4 · 1.7.5 없음
- 결과:

### C83-S1 · 공지 판정 · 집계 쿼리 실행 계획(운영 · 배포 뒤 · 설계서 §5 2-1)
- 카드: C83
- 단계: 사후
- 선행: 5264fa99 배포(끝)
- 기대: 판정 SQL = `idx_audit_logs_user` Index Cond 에 user_id · created_at 함께 · 50ms 이하 / D 집계 = 2초 이하 · 넘으면 색인 설계(설계서 §5 2-1)
- 확인: Harold 실행 · 명령은 그 시각에 하나씩(공지 시작 뒤 감사 기록이 가장 많은 사람 계정 → 그 계정으로 판정 SQL `EXPLAIN (ANALYZE, BUFFERS)` → D 집계 `EXPLAIN (ANALYZE, BUFFERS)`)
- 결과:

### C83-S2 · 공지 후속 배포(구현 2R · 3R · 4R 수정분 + D 10개씩 · 확인한 업체 먼저)
- 카드: C83
- 단계: 사후
- 선행: 커밋(작업 트리 = SecurityNoticeCard.tsx · SecurityReportPage.tsx · security-report.ts · CustomerNoticeAckTab.tsx · customer-notice.ts(정렬) · customer-notice-1029.test.ts)
- 기대: 백엔드(정렬 한 곳 · reload) + 프론트(build:safe) · DDL 0 · ENV 0 · 배포본 C 문구 = 「교체한 뒤 서비스가 정상 동작하는 것을 확인했습니다」(1차 배포본의 「로그인, 발송, 결과 조회」 문장 사라짐) · D = 10개씩 · 기본 전체 · 확인한 업체가 1쪽 먼저 · 「확인한 업체」 버튼
- 확인: 배포 뒤 hanjul.ai `/security-report` 화면 문구 · 슈퍼관리자 공지 확인 현황 1쪽 10개 · 쪽 번호 · 고객 계정 로그인 때 B 카드 · 「확인했습니다」 뒤 카드 사라짐
- 결과: 커밋 76605ad7(19:40) · 18cc05e2(1029 밤) · 배포 = Harold 1030 「세션 마무리하자」로 완료로 받음(메모리 session_wrap_means_deployed) · 서버 머리 = 1031 Harold 출력 18cc05e2 로 맞춤(pulled · deployed_head)

### C82-S1 · 싱크 키 발급 = 설치 서버 공인 IP 필수 · 출발지 등록 한 번에(배포 뒤 실측 · 테스트계정)
- 카드: C82
- 단계: 사후
- 선행: 코드 배포(백엔드 + 프론트 · DDL 0 · ENV 0 · 새 컬럼 0)
- 기대: 슈퍼관리자 테스트계정 고객사 상세 Sync 탭 = 「접속 허용 IP」 칸이 뜬다 · 「API Key 재발급」 확인 칸에 「설치 서버 공인 IP」(빈 칸이면 확인 잠김 · 192.168 같은 사설 주소는 사유와 함께 거절) · 시험 PC 공인 IP 로 재발급 = 완료 알림에 「접속 허용 IP … 를 국외 접근 통제에 함께 등록했습니다」 · 칸에 그 IP 한 줄(사유 「싱크에이전트 키 발급 출발지」) · 설계서 `docs/2026-10-29-sync-key-origin-required-design.md` §2
- 확인: 배포 창 SQL `SELECT host(a.cidr) AS ip, a.reason, a.is_active, a.created_at FROM access_origin_allowlist a JOIN users u ON u.company_id = a.company_id WHERE u.login_id = 'hoyun' AND a.scope = 'company_agent' ORDER BY a.created_at DESC LIMIT 5;` 맨 위 = 방금 넣은 IP · 활성
- 결과:

### C84-S1 · 여정 담당자 안내 실측(배포 뒤 1건 · 테스트계정)
- 카드: C84
- 단계: 사후
- 선행: C84-DDL-2 · 코드 배포 · C84-DDL-1
- 기대: 테스트계정에서 1번 칸 「바로」 · 문자 칸 여정을 켜고 시험 고객 1명 진입 → 첫 발송이 10~20분 미뤄지고 그 전에 「[발송 전 안내]」(바로 보내는 칸 줄 · 짧은 정지 주소)가 만든 계정 번호로 옴 → 그 뒤 고객 문자 → 결과가 나오면 「[여정 발송 결과]」 1통 · 같은 날 두 번째 고객은 미루지 않고 바로
- 확인: 배포 창 SQL(안내 기록 · 큐 행 · 결과 기록) · 그 시각에 하나씩
- 결과:

### C85-S1 · 추천 타겟 날짜 칸 · 주소록 더하기 실측(배포 뒤 · 테스트계정)
- 카드: C85
- 단계: 사후
- 선행: 코드 배포(백엔드 + 프론트 · DDL 0 · ENV 0)
- 기대: ① 한줄로 「다음 달 생일 고객」 제안 → 추천 타겟 상세 「추출 대상 리스트 보기」 생일 칸 = `YYYY-MM-DD`(시각 꼬리 0 · DB 값 그대로) ② 직접발송 직접입력 번호 1개 → 주소록 [발송 목록에 더하기] → 직접입력 번호가 남고 주소록 번호가 뒤에 붙음 · 알림 「N명을 지금 명단에 더했어요」 ③ 알림톡 창 [중복제거] 켜짐 = 이미 있는 번호는 「중복 M명 제외」 · 설계서 `docs/2026-10-31-target-date-addressbook-append-design.md`
- 확인: 화면(Harold · 테스트계정) · 서버 명령 0
- 결과:

### C86-S1 · AI 오퍼레이터 되묻기 링크 실측(배포 뒤 · 테스트계정)
- 카드: C86
- 단계: 사후
- 선행: 코드 배포(백엔드 + 프론트 · DDL 0 · ENV 0)
- 기대: ① AI 오퍼레이터 AI 한줄로에 주소가 든 한 줄(예: 「가을 신상 할인 문자 https://테스트계정 쇼핑몰 주소」) → 되묻기 단계에 「문자에 넣을 링크 주소」 칸이 그 주소로 미리 채워져 있음 → 만들기 → 문안마다 그 주소 한 번 · 채널 SMS 였으면 결과 카드 LMS ② 주소 없는 한 줄 + AI 가 링크를 물으면 그 칸에 `www.` 주소를 적어도 받음 → 문안에 적은 그대로 `www.…`(Harold 1031 「적은 그대로 넣기」) ③ 링크를 등록한 회사(테스트계정에 브랜드 링크 1개)로 만들기 → 문안에 등록 링크 주소(지금은 사라짐) ④ 결과 카드 꾸미기 · 다듬기 뒤에도 주소 그대로 · 설계서 `docs/2026-10-31-ai-line-answer-link-design.md` ⑤ 뒤로가기: 빠진 정보 질문에 답한 뒤 확인 판에서 「‹ 빠진 정보」 → 적은 답이 칸에 그대로 · 고쳐 다음 → 확인 판(대상 · 칼럼 그대로) · 카톡 한 줄이면 빠진 정보에서 「‹ 채널」
- 확인: 화면(Harold · 테스트계정) · 서버 명령 0
- 결과:

### C87-S1 · 이미지 스튜디오 새 제작 = 입력 칸 처음으로(배포 뒤 · 테스트계정)
- 카드: C87
- 단계: 사후
- 선행: 코드 배포(프론트 · DDL 0 · ENV 0)
- 기대: 포스터 하나 만들기(문구 · 장면 힌트 · 상품) → 「템플릿으로」 → 같은 템플릿 또는 다른 템플릿 고르기 → 문구 칸 = 그 템플릿 기본 문구 · 장면 힌트 · 상품 = 비어 있음 / 결과 화면 「문구·상품 수정」 = 방금 넣은 값 그대로
- 확인: 화면(Harold · 테스트계정) · 서버 명령 0
- 결과:

### C88-S1 · 이미지 스튜디오 예시 서빙본 미리 만들기 · 새 템플릿 예시 생성(배포 뒤 · 서버 안)
- 카드: C88
- 단계: 사후
- 선행: 백엔드 배포(build:safe + reload · 프론트 무변경 · DDL 0 · ENV 0)
- 기대: ① `scripts/studio-samples.ts warm` = 기존 582장 서빙본(1400px) 미리 만듦 · 원본 합 1.5GB → 서빙본 합 출력(AI 0) ② `make 20` = 첫 20장 · 첫 줄 엔진 이름 · 실패 3 이면 멈춤 → Google 청구로 장당 값 대조 ③ 나머지 `make 180` · 끝 줄 「남은 예시 없는 템플릿 0개」 · 봄 · 여름 두 장은 파일 자체가 갈라져 있으면 옆 폴더로 옮긴 뒤 `make 2 fashion-spring-outing,fashion-summer-resort`
- 확인: 서버 출력(Harold) · 화면 = 갤러리 첫 쪽 카드가 바로 뜸 · 쇼핑몰·상품컷 · 신상·기획전 탭 · 패션 세부 아우터 · 상의 · 하의·원피스 · 뷰티 세부 보습 예시 그림
- 결과: ① warm 1101 = 582장 원본 합 1473.8MB → 서빙본 합 199.3MB(한 장 평균 2.5MB → 0.3MB · Harold 출력) ② make 200 = GPT 로 시작 → Harold 1101 「이번까지만 제미나이」로 멈추고 STUDIO_IMAGE_ENGINE=gemini 로 다시 띄움(GPT 로 이미 만든 장은 그대로) · 진행 중

### C89-DDL-1 · journeys.copy_facts(여정 사람 값 원장 · 설계서 2026-11-01-journey-recurrence-prevention-design.md §4 DDL-A)
- 카드: C89
- 단계: DDL
- 선행: 코드 배포
- 의미 바꿈: 아니오(칸 추가 · 넣기 전 = 원장 안 정함 = 옛 동작 · 채우기 주소만 「DB 마이그레이션 필요」)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'journeys' AND column_name = 'copy_facts';
- 확인: copy_facts · jsonb 한 줄
- 결과: 1101 Harold 실행(배포 d6e05ff5 뒤) · 출력 SET · ALTER TABLE · 통합 확인 SQL 12행 중 `journeys.copy_facts | jsonb` → 기대값 같음

> C89-DDL-1 · 배포 뒤 · 넓힘 · 되돌리기 = 남겨도 무해

```sql ddl:C89-DDL-1
SET lock_timeout = '3s';
ALTER TABLE journeys ADD COLUMN IF NOT EXISTS copy_facts jsonb NULL;
```

### C89-DDL-2 · spam_filter_test_results 첫 판정 · 확정 시각 · 확정 뒤 수신(설계서 §4 DDL-B)
- 카드: C89
- 단계: DDL
- 선행: 코드 배포
- 의미 바꿈: 아니오(칸 추가 · 넣기 전 = 판정은 그대로 · 기록과 하루 측정만 건너뜀)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'spam_filter_test_results' AND column_name IN ('first_result', 'decided_at', 'late_report_at') ORDER BY 1;
- 확인: decided_at · first_result · late_report_at 세 줄 · result 칸 CHECK 제약 없음(시험 DB 1101 확인 · 운영은 같은 확인 SQL 로)
- 결과: 1101 Harold 실행 · 출력 SET · ALTER TABLE · 통합 확인 SQL = decided_at · late_report_at timestamp with time zone · first_result character varying · spam_filter_test_results CHECK 제약 0행(pg_constraint contype 'c') → 기대값 같음

> C89-DDL-2 · 배포 뒤 · 넓힘 · 되돌리기 = 남겨도 무해

```sql ddl:C89-DDL-2
SET lock_timeout = '3s';
ALTER TABLE spam_filter_test_results
  ADD COLUMN IF NOT EXISTS first_result varchar(20) NULL,
  ADD COLUMN IF NOT EXISTS decided_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS late_report_at timestamptz NULL;
```

### C89-DDL-3 · spam_test_probes(스팸 검사 확인 문자 · 설계서 §4 DDL-C)
- 카드: C89
- 단계: DDL
- 선행: 코드 배포
- 의미 바꿈: 아니오(새 표 · 만들기 전 = 확인 문자 0 · 창 닫힌 확인 중 = 검사 장애 + 경보)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name FROM information_schema.tables WHERE table_name = 'spam_test_probes';
- 확인: spam_test_probes 한 줄
- 결과: 1101 Harold 실행 · 출력 SET · CREATE TABLE · CREATE INDEX × 2 · 통합 확인 SQL = spam_test_probes table · idx_spam_test_probes_open · idx_spam_test_probes_device index → 기대값 같음

> C89-DDL-3 · 배포 뒤 · 새 표 · 되돌리기 = 남겨도 무해(코드가 표 없음으로 돌아간다)

```sql ddl:C89-DDL-3
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS spam_test_probes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  result_id uuid NOT NULL UNIQUE REFERENCES spam_filter_test_results(id) ON DELETE CASCADE,
  phone varchar(20) NOT NULL,
  carrier varchar(20) NOT NULL,
  nonce varchar(12) NOT NULL,
  message_hash varchar(64) NOT NULL UNIQUE,
  status varchar(12) NOT NULL CHECK (status IN ('claimed', 'sent', 'received', 'expired')),
  attempts smallint NOT NULL DEFAULT 1,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz NULL,
  deadline_at timestamptz NULL,
  decided_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS idx_spam_test_probes_open ON spam_test_probes (status, deadline_at) WHERE status IN ('claimed', 'sent');
CREATE INDEX IF NOT EXISTS idx_spam_test_probes_device ON spam_test_probes (phone, carrier);
```

### C89-DDL-4 · spam_filter_devices.last_body_report_at(본문 보고 단말 · 설계서 §4 DDL-E)
- 카드: C89
- 단계: DDL
- 선행: 코드 배포
- 의미 바꿈: 아니오(칸 추가 · 넣기 전 = 확인 문자 0 · 보고 경로는 last_seen_at 만 · 503 없음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'spam_filter_devices' AND column_name = 'last_body_report_at';
- 확인: last_body_report_at · timestamp with time zone 한 줄
- 결과: 1101 Harold 실행 · 출력 SET · ALTER TABLE · 통합 확인 SQL = `spam_filter_devices.last_body_report_at | timestamp with time zone` → 기대값 같음

> C89-DDL-4 · 배포 뒤 · 넓힘 · 되돌리기 = 남겨도 무해

```sql ddl:C89-DDL-4
SET lock_timeout = '3s';
ALTER TABLE spam_filter_devices ADD COLUMN IF NOT EXISTS last_body_report_at timestamptz NULL;
```

### C89-DDL-5 · journey_pretest_candidates(여정 보내기 전 재작성 후보 · 설계서 §4 DDL-D)
- 카드: C89
- 단계: DDL
- 선행: 코드 배포
- 의미 바꿈: 아니오(새 표 · 만들기 전 = 확정 차단에서 재작성 없이 여정 정지 · 차감 0)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name FROM information_schema.tables WHERE table_name = 'journey_pretest_candidates';
- 확인: journey_pretest_candidates 한 줄
- 결과: 1101 Harold 실행 · 출력 SET · CREATE TABLE · 통합 확인 SQL = journey_pretest_candidates table → 기대값 같음

> C89-DDL-5 · 배포 뒤 · 새 표 · 되돌리기 = 남겨도 무해

```sql ddl:C89-DDL-5
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS journey_pretest_candidates (
  snapshot_id uuid PRIMARY KEY REFERENCES journey_step_snapshots(id) ON DELETE CASCADE,
  step_id uuid NOT NULL,
  body text NULL,
  subject text NULL,
  check_key varchar(64) NULL,
  status varchar(12) NOT NULL CHECK (status IN ('generating', 'testing', 'passed', 'blocked', 'failed')),
  claim_token uuid NULL,
  claimed_at timestamptz NULL,
  regen_count smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

### C89-S1 · 여정 재발 방지 배포 1 실측(배포 뒤 · 테스트계정)
- 카드: C89
- 단계: 사후
- 선행: 코드 배포 · C89-DDL-1~5
- 기대: 설계서 docs/2026-11-01-journey-recurrence-prevention-design.md §9 배포 1 · 회귀 두 줄 그대로(질문표 혜택 「첫 구매 10% 할인쿠폰」 + 링크 여정 = 칸마다 혜택 · 링크 · 자리표시 0 / 늦은 통신사 = 「확인 중 · n분째」 → 통과 / 확인 중 회차 다음 회차 = 새 검사 0 · 차감 0)
- 확인: 화면 · 그 시각 SQL 하나씩
- 결과:

### C92-S1 · 여정 작업 화면 후속 실측(화면 전체 · 휴대폰 280 · 최대 인원 선택 · 날짜 기준 · 한 번 보내기 대상 전원 · 배포 뒤 · 테스트계정)
- 카드: C92
- 단계: 사후
- 선행: 코드 배포(DDL 0)
- 기대: ① 여정 작업 화면 = 창이 화면 전체(둥근 모서리 0) · 큰 화면은 작업대 가운데 1360 · 휴대폰 틀 280 · PC 글 13 ② 켜기 확인 창 · 일괄 켜기에서 최대 인원을 비우면 위험 안내 한 줄 · 비운 채 켜짐(저장값 NULL) ③ 상한을 비운 한 번 보내기 · 날짜 기준 여정 = 대상 수 = 실행 수(B-1101-7 ①② · 10만 넘는 실 사례는 운영에 없음 · 실 PG 시험이 묶음 3 으로 7명 전원 확인)
- 확인: 화면 · 테스트계정 여정 하나 켠 뒤 그 여정의 실행 수 SQL 하나(docker exec 포함 한 줄로 드린다)
- 결과:

### C91-S1 · 여정 재발 방지 배포 2 실측(3단 칸 화면 · 점검 판 · 칸 저장 뒤 자동 스팸 검사 · 메모리 · AI 출구 · 배포 뒤 · 테스트계정)
- 카드: C91
- 단계: 사후
- 선행: 코드 배포(DDL 0)
- 기대: 설계서 docs/2026-11-01-journey-recurrence-prevention-design.md §9 배포 2 그대로(3단 화면 1440 · 1280 · 390 / 점검 판 판정 문장 = 켜기 칩 = 레일 점 / 칸을 저장하면 20초 안팎에 점검 판 「검사 중」 → 통과 · 같은 날 같은 글 다시 저장 = 새 차감 0 / 메모리 = 목소리 없는 회사 생성 지시문에 메모리 블록(로그 길이만 · 원문 출력 금지) / AI 다듬기 결과에 「고칠 것」 줄)
- 확인: 화면 · 그 시각 SQL 하나씩(차감 = 크레딧 · 선불 원장 그 시각)
- 결과:

### C90-S1 · 크레딧 컨트롤타워 사전 실측(이력 없는 회사 · 미래 · 소급 적용일 · 후불 11월 리셋 전 초과 · 리셋 시각 없는 잔액 · 결제 방식 값)
- 카드: C90
- 단계: 사전
- 선행: 없음
- 기대: ② 미래 0 · ③ 0행 · ④ 0 · ⑤ prepaid · postpaid 두 줄뿐 · ⑥ not_first_row 전부 0 · 11월 날짜 줄 0 · ⑦ 0 · ⑧ 0행(설계서 docs/2026-11-01-credit-control-tower-design.md §9 사전 SQL ①~⑧ · ① 은 수를 보고 대체값 대상만 기록)
- 확인: 여덟 결과 그대로(SQL 원문 = 설계서 §9)
- 결과: 1101 Harold 실행 ①~⑤ · ① 0 · ② 미래 0 · 소급 141 · ③ 0행 · ④ 0 · ⑤ postpaid 89 · prepaid 59 → ②~⑤ 기대값 같음 · 소급 141 은 ② SQL 이 전 기간을 세어 판정 못 함 → ⑥~⑧ 추가(시험 그릇 칸 · 문법 + 손 이력 기대값 같음) · ⑥ 2026-07-26 141 · not_first 0(표 신설 기준선 행) · ⑦ 0 · ⑧ 0행 → 기대값 같음

### C90-DDL-1 · ai_credit_transactions.seq(원장 순번) · plan_month_credits(그 달 월 크레딧 고정표) · ★ 배포 앞
- 카드: C90
- 단계: DDL
- 선행: C90-S1
- 의미 바꿈: 아니오(칸 · 표 추가만 · seq 는 기본값 없음 = 옛 코드 줄은 seq 없음 · 옛 코드는 이 칸 · 표를 읽지도 쓰지도 않는다 · 새 코드는 원장 INSERT 마다 nextval 로 채우므로 **배포 앞**에 넣는다 = 새 줄은 언제나 seq · Codex 구현 5R 구조 처방)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, column_default FROM information_schema.columns WHERE table_name = 'ai_credit_transactions' AND column_name = 'seq'; SELECT table_name FROM information_schema.tables WHERE table_name = 'plan_month_credits';
- 확인: seq 한 줄(column_default 비어 있음 = 정상 · 새 코드가 nextval 로 채운다) · plan_month_credits 한 줄
- 결과: **순서 어긋남** · C90 이 C89 커밋 d6e05ff5(1101 18:43)에 함께 들어가 DDL-1 보다 먼저 배포 → 18:48 1일 지급 패스가 회사마다 「column seq … does not exist」로 실패 · 회사마다 경보 1통(100통 넘음) · 1101 Harold 이 블록 실행 = 세 객체 이미 있음(NOTICE already exists × 3 · 그 전에 넣은 것 = C89 세션이 경보 문자 접수(18:49 화면) 뒤 드린 같은 블록 · Harold 출력 SET · CREATE SEQUENCE · ALTER TABLE · ALTER SEQUENCE · CREATE TABLE · 그 뒤 이번 달 마감 안 된 대상 회사 0 · Harold 실측) · seq column_default 빈칸 · plan_month_credits 1행 → 기대값 같음

> C90-DDL-1 · 배포 앞 · 추가만 · 되돌리기 = 설계서 docs/2026-11-01-credit-control-tower-design.md §7 되돌리기 줄(새 코드를 내린 뒤에만)

```sql ddl:C90-DDL-1
SET lock_timeout = '3s';
CREATE SEQUENCE IF NOT EXISTS ai_credit_tx_seq;
ALTER TABLE ai_credit_transactions ADD COLUMN IF NOT EXISTS seq bigint;
ALTER SEQUENCE ai_credit_tx_seq OWNED BY ai_credit_transactions.seq;
CREATE TABLE IF NOT EXISTS plan_month_credits (
  month      date        NOT NULL,
  plan_code  varchar(20) NOT NULL,
  credits    integer     NOT NULL CHECK (credits >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (month, plan_code)
);
```

### C90-DDL-2 · ai_credit_tx_company_seq 색인(대조 워커 · 환불 직전 행)
- 카드: C90
- 단계: DDL
- 선행: C90-DDL-1
- 의미 바꿈: 아니오(색인 · 트랜잭션 밖에서 단독 실행)
- 기대: 서버 psql 에서 아래 한 문장 · 확인 = SELECT indexname FROM pg_indexes WHERE tablename = 'ai_credit_transactions' AND indexname = 'ai_credit_tx_company_seq';
- 확인: 한 줄
- 결과: 1101 Harold 실행(C89 세션 안내 · 단독 문장) · 출력 CREATE INDEX · 통합 확인 SQL = ai_credit_tx_company_seq index 한 줄 · indisvalid 거짓 0행 → 기대값 같음

> C90-DDL-2 · 배포 뒤 · 단독 실행(CONCURRENTLY)

```sql ddl:C90-DDL-2
CREATE INDEX CONCURRENTLY IF NOT EXISTS ai_credit_tx_company_seq ON ai_credit_transactions (company_id, seq);
```

### C93-S0 · 엔진 재설계 사전 실측(켜진 채 실행 0 인 한 번 보내기 · DDL-1 앞)
- 카드: C93
- 단계: 사전
- 선행: 없음
- 기대: 켜진 한 번 보내기 중 실행 0 인 여정 수 = 0(있으면 DDL-1 이 「넣음」으로 찍기 전에 그 여정을 확인 · 설계서 §5 SC-4)
- 확인: 결과 수 그대로(SQL = 그 창에서 docker 한 줄)
- 결과: 2026-11-02 Harold 실행 · active_one_shot_no_exec = 0

### C93-S1 · 엔진 재설계 실측(배포 뒤 · 테스트계정)
- 카드: C93
- 단계: 사후
- 선행: C93-DDL-1 · C93-DDL-2 · C93-DDL-3 · 코드 배포
- 기대: ① 테스트계정 한 번 보내기 켜기 = 실행 수 = 대상 수 · one_shot_dispatched_at 찍힘 · 넣기 대기 NULL ② 문자 칸 문안을 고치면 그 칸만 검사를 기다리고 통과 뒤 나감 · 담당자 「발송 전 안내」 문자 0 ③ 상황판 주소(주간 요약 또는 직접 발급) = 한눈에 · 여정 · 자동마케팅 · 플래너 메뉴 · 휴대폰 폭 ④ 충전 승인 링크 = 누르면 확인 창 ⑤ 자동마케팅 수정 창 오른쪽 점검 판 ⑥ 배포 뒤 첫 시간 운영 경보에 journey-executor-lag · journey-watcher-budget · spam-queue-lag 0
- 확인: 화면(Harold · 테스트계정) · 그 시각 SQL 하나씩(docker 한 줄)
- 결과: 2026-11-02 배포 bec5d5d5(pull · 백엔드 build:safe · reload 07:45:30 · 프론트 build:safe) · 기동 = 새 워커 시작 줄(weekly-digest · 여정 · 자동마케팅) · 재시작 뒤 오류 로그 0 · 첫 주간 요약 받는 회사 = 주식회사 인비토 하나(켜진 여정 2 · 자동마케팅 0 · 직원이 받아 ③ 확인) · ①②④⑤⑥ 남음

### C93-DDL-1 · journeys 한 번 보내기 넣기 대기 · 넣기 완료 시각(엔진 재설계 E1-2) · ★ 배포 앞
- 카드: C93
- 단계: DDL
- 선행: 없음(배포 앞 · 앞 확인 SQL = 켜진 채 실행 0 인 한 번 보내기 수)
- 의미 바꿈: 아니오(칸 추가 · 옛 코드는 읽지 않는다 · 초안이 아닌 한 번 보내기 = 「넣음」으로 찍어 배포 뒤 다시 뽑지 않는다 · 초안 = NULL 그대로 · 설계서 docs/2026-11-01-journey-automarketing-engine-design.md §5)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'journeys' AND column_name IN ('one_shot_dispatch_pending_at', 'one_shot_dispatched_at') ORDER BY 1; + 초안 아닌 한 번 보내기 중 one_shot_dispatched_at NULL 0
- 확인: 두 줄 timestamp with time zone · NULL 0
- 결과: 2026-11-02 Harold 실행 · ALTER TABLE · UPDATE 0 · 두 칸 timestamp with time zone · 초안 아닌 한 번 보내기 NULL 0

> C93-DDL-1 · 배포 앞 · 추가 + 기준선 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C93-DDL-1
SET lock_timeout = '3s';
ALTER TABLE journeys
  ADD COLUMN IF NOT EXISTS one_shot_dispatch_pending_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS one_shot_dispatched_at timestamptz NULL;
UPDATE journeys SET one_shot_dispatched_at = NOW()
 WHERE start_kind = 'one_shot' AND one_shot_dispatched_at IS NULL AND status <> 'draft';
```

### C93-DDL-2 · manager_weekly_digests(담당자 주간 요약 기록 · 엔진 재설계 E4-2)
- 카드: C93
- 단계: DDL
- 선행: 없음
- 의미 바꿈: 아니오(새 표 · 없으면 주간 요약을 건너뛰고 운영 경보)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name FROM information_schema.tables WHERE table_name = 'manager_weekly_digests';
- 확인: 한 줄
- 결과: 2026-11-02 Harold 실행 · CREATE TABLE · information_schema.tables 한 줄

> C93-DDL-2 · 배포 앞 · 새 표 · 되돌리기 = 남겨도 무해

```sql ddl:C93-DDL-2
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS manager_weekly_digests (
  company_id uuid NOT NULL,
  owner_key  text NOT NULL,
  week_start date NOT NULL,
  attempts   smallint NOT NULL DEFAULT 0,
  sent_at    timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, owner_key, week_start)
);
```

### C93-DDL-3 · journey_pretest_schedules.snapshot_id · notice_sent_at(검사 기록에 검사한 판 · 담당자 안내 원장 · 엔진 재설계 E3-2 · E3-3 · Codex 구현 1R) · ★ 배포 앞
- 카드: C93
- 단계: DDL
- 선행: 없음
- 의미 바꿈: 아니오(칸 추가 · 옛 코드는 넣지 않는다 · 새 코드는 칸이 없으면 검사 스캔을 열지 않고 운영 경보 · 통과한 글은 그대로 나감 · notice_sent_at = 보류 · 지연 안내를 보냈는가(NULL = 보낼 것))
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'journey_pretest_schedules' AND column_name IN ('snapshot_id', 'notice_sent_at') ORDER BY 1;
- 확인: notice_sent_at · timestamp with time zone / snapshot_id · uuid 두 줄
- 결과: 2026-11-02 Harold 실행 · ALTER TABLE · notice_attempts smallint(C84) · notice_sent_at timestamp with time zone · snapshot_id uuid 세 줄

> C93-DDL-3 · 배포 앞 · 넓힘 · 되돌리기 = 남겨도 무해

```sql ddl:C93-DDL-3
SET lock_timeout = '3s';
ALTER TABLE journey_pretest_schedules
  ADD COLUMN IF NOT EXISTS snapshot_id uuid NULL,
  ADD COLUMN IF NOT EXISTS notice_sent_at timestamptz NULL;
```

### C94-DDL-1 · system_alert_pending(경보 원장 · 못 보낸 한 번뿐인 사건 · 설계서 docs/2026-11-01-credit-control-tower-design.md §17-3) · ★ 배포 앞
- 카드: C94
- 단계: DDL
- 선행: 없음(C93 = bec5d5d5 배포 끝 1102)
- 의미 바꿈: 아니오(새 표 · 옛 코드는 읽지도 쓰지도 않는다 · 새 코드는 표가 없으면 사건을 닫지 않고 「경보 원장 표 없음」 경보 = **배포 앞**에 넣는다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'system_alert_pending' ORDER BY ordinal_position;
- 확인: 8줄(pass text · item_key text · company_id text · error text · title text · action text · total integer · created_at timestamp with time zone)
- 결과: 2026-11-02 Harold 실행 · 출력 SET · CREATE TABLE(already exists 알림 없음 = 새로 만듦) · 확인 SQL 8줄(pass · item_key · company_id · error · title · action = text · total = integer · created_at = timestamp with time zone) → 기대값 같음

> C94-DDL-1 · 배포 앞 · 새 표 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C94-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS system_alert_pending (
  pass       text        NOT NULL,
  item_key   text        NOT NULL,
  company_id text,
  error      text        NOT NULL,
  title      text        NOT NULL,
  action     text        NOT NULL,
  total      integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pass, item_key)
);
```

### C94-S1 · 크레딧 편입 · 경보 편입 실측(배포 뒤)
- 카드: C94
- 단계: 사후
- 선행: C94-DDL-1 · 코드 배포
- 기대: ① 배포 뒤 첫 시간 백엔드 로그에 `경보 원장 넣기 실패` · `system_alert_pending` 오류 0 ② `SELECT pass, COUNT(*) FROM system_alert_pending GROUP BY pass` = 0행이거나 한 시간 안에 비워짐(쌓이지 않음) ③ AI 사용량 화면 · 크레딧 화면 정상(한도 칸 없음 · 크레딧 사용률) ④ 운영 경보 문자 = 같은 원인 여러 곳이 한 통으로
- 확인: 로그 줄 · SQL 결과 · 화면(Harold)
- 결과: 1차 2026-11-02 11시 5x분 Harold 실행(배포 8372eb16 · 재시작 11:47:50 뒤) · system_alert_pending 0행 · 재시작 뒤 로그(out · err)에 경보 원장 표 · 없는 칸/표 오류(42P01 · 42703) 0줄 → ①② 1차 기대값 같음 · 2차 12:48(재시작 뒤 한 시간) 같은 조회 = 0행 · 0줄 → **①② 닫힘**(첫 한 시간 원장 쌓임 0 · 관련 오류 0) · ③ 화면 정상(Harold 확인 12:5x · /ai-usage = 월 호출 한도 칸 없음 · 크레딧 사용률) · 남은 = ④ 경보 한 통(경보가 생길 때)

### C95-S1 · 엔진 빈칸 묶음 실측(배포 뒤 · 설계서 docs/2026-11-01-journey-automarketing-engine-design.md §16)
- 카드: C95
- 단계: 사후
- 선행: 코드 배포(DDL 0 · ENV 0 · 백엔드만)
- 기대: ① 재시작 뒤 백엔드 로그에 직접발송 워커 시작 줄 · `처리 실패` 0 ② 배포 뒤 첫 시간 운영 경보에 direct-send-queue-lag · operator-send-lag · operator-generate-lag 0 ③ 테스트계정 직접발송 1건 = 접수 → 적재 → 완료(campaigns.send_phase 끝 · send_config 에 loadParkedAt · loadChunk 남지 않음 · loadProgress · loadFinalizing 은 종결 기록이라 남는 것이 정상 · `direct-send-worker.ts:936 · 976`) ④ 테스트계정 여정 켜기 확인 창 = 매장번호 확인 정상 · [타겟 확인] 날짜 기준 수에 「+」 없음
- 확인: 로그 줄 · 경보 수 SQL · 화면(Harold · 테스트계정)
- 결과: 2026-11-02 Harold 출력 · ① 워커 시작 줄 12:02:29 · 12:15:28(`회사별 줄 2 + 작은 줄 1 · 몫 120초`) · 12:15:12 종료 신호 `적재 중 0개 … 내려놓고 끝냅니다` · 오류 로그 직접발송 워커 줄 0 ② system_alert_state 밀림 키 셋 0 rows ③ 배포 뒤 직접발송 2건(a2ee5428 · 96822b6c) sent · completed · 1/1 · parked f · in_chunk f · finalizing t · loadProgress sent 1 · 대기열 queued · processing 0 ④ 화면 = 남음 · ★ 12:02:14 백엔드 SIGSEGV(pm2.log `exited … via signal [SIGSEGV]` · 자동 재기동) = .62 메모리 고장 계열(같은 날 11:01 hanjul02 SIGSEGV) · 걸린 캠페인 0

### C96-S0 · 묶음 발송 사전 확인(MySQL 큐 표 엔진 · 같은 계정 다른 연결 처리 목록 · 설계서 docs/2026-11-02-journey-batch-send-design.md 3-8 I1 · I4) · ★ 배포 앞
- 카드: C96
- 단계: 사전
- 선행: 없음
- 기대: 서버 백엔드 폴더에서 ts-node 한 번(지금 도는 백엔드와 같은 MySQL 접속 · smsuser 직접 접속은 1045 거부 = OPS §1) · 출력 `I1 engines [{"engine":"InnoDB",...}]`(InnoDB 한 줄만) · `I4 other-thread visible 1`
- 확인: 두 줄 그대로 · I1 에 InnoDB 밖 엔진이 있으면 그 표 이름 확인(이중 발송 0 은 그대로 · 일부만 든 단위 = 증명 못 함 → 닫음) · I4 가 0 이면 배포하지 않는다(종료 증명이 안 돼 결과 불명 단위가 1시간 뒤 닫힌다 = 다시 안 보냄 · 정산 환불)
- 결과: 2026-11-02 15:08 Harold 실행 · I4 other-thread visible 1(기대값 같음) · I1 = InnoDB 137 + ENGINE null 1 = `SMSQ_SEND` · TABLE_TYPE VIEW(뷰라 자기 엔진 없음 · Harold 두 번째 출력) · 이 카드의 확인 규칙대로 I1 밖 표는 배포를 막지 않는다(이중 발송 0 그대로) · 배포 관문 I4 = 맞음 → DDL-1 로

### C96-DDL-1 · journey_step_campaigns.seq(이어 붙임 순번 칸만 · 새 색인 0 · 설계서 §5 · I6) · ★ 배포 앞
- 카드: C96
- 단계: DDL
- 선행: C96-S0
- 의미 바꿈: 아니오(칸 추가 · 옛 행 = 0 · 3열 기본 키 그대로 = 옛 코드의 `ON CONFLICT (journey_id, step_id, send_date)` 와 그 경합이 지금과 같다 · 새 코드는 칸이 없으면 칸을 뺀 같은 문장 + 운영 경보 journey-step-campaign-seq-missing)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, column_default, is_nullable FROM information_schema.columns WHERE table_name = 'journey_step_campaigns' AND column_name = 'seq';
- 확인: seq · smallint · 0 · NO 한 줄
- 결과: 2026-11-02 Harold 실행 · SET · ALTER TABLE · `seq | smallint | 0 | NO` 1 row(기대값 같음)

> C96-DDL-1 · 배포 앞 · 칸 추가 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C96-DDL-1
SET lock_timeout = '3s';
ALTER TABLE journey_step_campaigns ADD COLUMN IF NOT EXISTS seq smallint NOT NULL DEFAULT 0;
```

### C96-DDL-2A · journey_step_campaigns 4열 유일 색인(배포 뒤 · 옛 프로세스 0 확인 뒤 · I6)
- 카드: C96
- 단계: DDL
- 선행: C96-DDL-1 · 코드 배포 · pm2 status 로 새 프로세스 하나(옛 코드 프로세스 0)
- 의미 바꿈: 아니오(색인 추가 · 새 코드의 만들기 = 대상 없는 ON CONFLICT DO NOTHING = 색인이 있든 없든 같은 문장)
- 기대: 서버 psql 에서 아래 블록(트랜잭션 밖 · 그 문장 하나) · 확인 = SELECT i.indisvalid FROM pg_index i WHERE i.indexrelid = 'journey_step_campaigns_seq_uidx'::regclass;
- 확인: t 한 줄(f 면 DROP INDEX CONCURRENTLY IF EXISTS journey_step_campaigns_seq_uidx; 뒤 다시)
- 결과: 1103 Harold 실행(C96 · C98 · 이미지 스튜디오 한 배포 3af58654 · 새 PID 2674452 08:47:20 · 옛 프로세스 0) = CREATE INDEX · indisvalid t

> C96-DDL-2A · 배포 뒤 · 색인 추가 · 되돌리기 = DROP INDEX CONCURRENTLY IF EXISTS journey_step_campaigns_seq_uidx;

```sql ddl:C96-DDL-2A
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS journey_step_campaigns_seq_uidx ON journey_step_campaigns (journey_id, step_id, send_date, seq);
```

### C96-DDL-2B · journey_step_campaigns 기본 키 = 4열(이어 붙임 열림 · 배포 뒤 · I6)
- 카드: C96
- 단계: DDL
- 선행: C96-DDL-2A(indisvalid = t)
- 의미 바꿈: 예(같은 날 같은 칸에 순번 1 이상 캠페인을 만들 수 있다 = 증명 못 해 닫은 단위 뒤 이어 붙임 · 옛 코드가 남아 있으면 그 문장이 42P10 = 그래서 옛 프로세스 0 뒤 · 새 코드는 회차마다 pg_index 기본 키 열 수로 연다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'journey_step_campaigns'::regclass AND contype = 'p';
- 확인: PRIMARY KEY (journey_id, step_id, send_date, seq) 한 줄
- 결과: 1103 Harold 실행 = NOTICE(색인 이름 → journey_step_campaigns_pkey) · SET · ALTER TABLE · 확인 = PRIMARY KEY (journey_id, step_id, send_date, seq)

> C96-DDL-2B · 배포 뒤 · 기본 키 바꿈 · 되돌리기 = 순번 1 이상 행이 0 일 때만 3열 기본 키로(그 SQL 은 그때 따로)

```sql ddl:C96-DDL-2B
SET lock_timeout = '3s';
ALTER TABLE journey_step_campaigns
  DROP CONSTRAINT journey_step_campaigns_pkey,
  ADD CONSTRAINT journey_step_campaigns_pkey PRIMARY KEY USING INDEX journey_step_campaigns_seq_uidx;
```

### C96-S1 · 묶음 발송 · 두 갈래 실측(배포 뒤 · 테스트계정)
- 카드: C96
- 단계: 사후
- 선행: C96-DDL-1 · 코드 배포 · C96-DDL-2A · C96-DDL-2B
- 기대: ① 배포 뒤 첫 회차 백엔드 로그 `[JourneyExecutor] 처리 완료(차례 N)` 줄 · `적재 단위 결과 불명` · `처리 실패` 0 ② 테스트계정 여정 1건 발송 = 그날 단계 캠페인 send_config 에 loadProtocol unit · loadUnit 남지 않음 · journey_step_logs sent 수 = campaigns.sent_count ③ 하루 묶음 여정(회원가입 등)의 새 진입 next_run_at = 다음날 아침 9시(칸 시각을 정했으면 그 시각) · 즉시 여정(구매 · 배송 · 예약)은 지금처럼 ④ 배포 뒤 첫 시간 운영 경보에 journey-step-campaign-seq-missing · journey-unit-unprovable 0
- 확인: 로그 줄 · 그 시각 SQL 하나씩(docker 한 줄) · 화면(Harold · 테스트계정)
- 화면 빌드: 1102 밤 배포에 프론트 build:safe 포함 · 23시 점검 취소로 점검 안내 창은 daab49e1(0a780fa3 되돌림 · 같은 날 15:49 push)에서 지워짐 · 서버 8372eb16 → daab49e1 프론트 순변경 = C96 두 파일뿐(JourneyActivationConfirmModal · JourneyStartCard · `git log --name-only 8372eb16..daab49e1 -- packages/frontend` = 0a780fa3 · 33f049c2 · daab49e1 세 커밋 · 점검 안내 세 파일은 `git log -p` 로 0a780fa3 과 daab49e1 패치가 줄 · 덩어리 머리 모두 정확히 뒤집힘 = 순변경 0 실측) · pull 끝 = daab49e1
- 결과:

### C98-S0 · 여정 · 자동마케팅 핵심 처방 사전 실측(배포 앞 · 설계서 docs/2026-11-02-journey-automarketing-core-fix-design.md §5)
- 카드: C98
- 단계: 사전
- 선행: 없음
- 기대: ① 켜진 여정 최신 판에 채울 자리([… 직접 · 작성해 · 수정해 · 입력해 · URL …])가 남은 문자 칸 수(0 이 아니면 그 칸 = 배포 뒤 첫 회차에 보류 · 담당자 안내 · 3-3) ② 「새로 가입한 고객」 축을 쓰는 켜진 자동마케팅 수(0 이 아니면 가입 근거가 생길 때까지 잠금 사유로 멈춤 · 3-6 D20) ③ 최근 7일 시스템 멈춤 여정 수(배포 뒤 첫 5분에 담당자 안내 한 통씩 · 7일 전 멈춤 = DDL-1 기준선 · 3-5 ①) ④ 카페24 가입일 값 꼴 분포(DML-2 의 형 변환 전) ⑤ standard_fields 행(field_key · category · data_type · sort_order · DML-1 전 같은 키 유무)
- 확인: 결과 그대로(SQL = 그 창에서 docker 한 줄씩)
- 결과: 1103 Harold 실행 = ① 0 · ② 0 · ③ 0행(최근 7일 멈춤 없음 = 배포 직후 멈춤 안내 0통) · ④ 0행(카페24 가입일 값 없음 · DML-2 예상 UPDATE 0) · ⑤ 32행 · joined_at 키 없음 · category store · data_type date 있음 · 최대 순서 32. Harold 「자사몰 연동은 전부 테스트 · 이에스페이먼츠만 우커머스 연동 · 여정 생성 없음」

### C98-DDL-1 · journeys 멈춤 안내 원장(pause_notice_for · pause_notice_attempts · 설계서 3-5 ①) · ★ 배포 앞
- 카드: C98
- 단계: DDL
- 선행: C98-S0
- 의미 바꿈: 아니오(칸 추가 · 옛 코드는 읽지 않는다 · 7일보다 오래된 멈춤 = 안내한 것으로 기준선 = 배포 직후 옛 멈춤 안내 0 · 새 코드는 칸이 없으면 안내 패스만 쉬고 운영 경보 journey-pause-notice-ddl)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, column_default, is_nullable FROM information_schema.columns WHERE table_name = 'journeys' AND column_name IN ('pause_notice_for', 'pause_notice_attempts') ORDER BY 1;
- 확인: pause_notice_attempts · smallint · 0 · NO / pause_notice_for · timestamp with time zone · (빈칸) · YES 두 줄
- 결과: 1103 Harold 실행 = SET · ALTER TABLE · UPDATE 3(7일보다 오래된 멈춤 3 = 안내 마침 기준선) · 확인 두 줄 기대 그대로

> C98-DDL-1 · 배포 앞 · 칸 추가 + 기준선 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C98-DDL-1
SET lock_timeout = '3s';
ALTER TABLE journeys
  ADD COLUMN IF NOT EXISTS pause_notice_for timestamptz NULL,
  ADD COLUMN IF NOT EXISTS pause_notice_attempts smallint NOT NULL DEFAULT 0;
UPDATE journeys SET pause_notice_for = paused_at
 WHERE status = 'paused' AND paused_at IS NOT NULL AND paused_at < NOW() - INTERVAL '7 days' AND pause_notice_for IS NULL;
```

### C98-DDL-2 · customers.joined_at(가입 근거 · 설계서 3-6 · D19 · D20) · ★ 배포 앞
- 카드: C98
- 단계: DDL
- 선행: C98-S0
- 의미 바꿈: 아니오(빈 칸 추가 · 옛 코드는 읽지 않는다 · 새 코드는 칸이 없으면 가입 근거 없음 = 신규 가입 여정 · 새로 가입 축 잠금)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'joined_at';
- 확인: joined_at · timestamp with time zone · YES 한 줄
- 결과: 1103 Harold 실행 = SET · ALTER TABLE · 확인 한 줄 기대 그대로

> C98-DDL-2 · 배포 앞 · 빈 칸 추가(표 다시 쓰기 0) · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C98-DDL-2
SET lock_timeout = '3s';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS joined_at timestamptz NULL;
```

### C98-DML-1 · standard_fields 「가입일」 행(설계서 3-6 · 표준 필드 = standard-field-map FIELD_MAP 과 같은 키)
- 카드: C98
- 단계: DML
- 선행: C98-S0 ⑤(같은 field_key 행 0 · category 값 확인) · C98-DDL-2
- 의미 바꿈: 아니오(행 추가 · 같은 키가 있으면 아무것도 안 함 · 읽는 곳 = 슈퍼관리자 표준 필드 화면 두 곳) · 서버 명령에 한글을 넣지 않으려고 표시 이름 = U& 이스케이프(= 「가입일」 · 실 PG 대조) · 설명 칸 비움
- 기대: INSERT 0 1 · 확인 = SELECT field_key, display_name, category, data_type, sort_order, is_active FROM standard_fields WHERE field_key = 'joined_at';
- 확인: joined_at · 가입일 · store · date · (맨 끝 순서) · t 한 줄
- 결과: 1103 Harold 실행 = INSERT 0 1 · 확인 = joined_at · 가입일 · store · date · 33 · t

> C98-DML-1 · 배포 앞 · 행 추가 · 되돌리기 = DELETE FROM standard_fields WHERE field_key = 'joined_at';

```sql dml:C98-DML-1
INSERT INTO standard_fields (field_key, display_name, category, data_type, sort_order, is_active)
SELECT 'joined_at', U&'\AC00\C785\C77C', 'store', 'date', COALESCE(MAX(sort_order), 0) + 1, true FROM standard_fields
ON CONFLICT (field_key) DO NOTHING;
```

### C98-DML-2 · 카페24 가입일 → customers.joined_at(배포 뒤 한 번 · 설계서 3-6)
- 카드: C98
- 단계: DML
- 선행: C98-DDL-2 · 코드 배포 · C98-S0 ④(값 꼴 = 시각대 붙은 ISO · 꼴이 다르면 이 블록을 고친 뒤)
- 의미 바꿈: 예(그 회사에 가입 근거가 생겨 신규 가입 여정 켜기 · 새로 가입 축이 열린다 · 옛 가입 시각은 기준선 · 72시간 규칙으로 진입 0)
- 기대: UPDATE n(S0 ④ 의 수 이하) · 확인 = SELECT COUNT(*) FROM customers WHERE joined_at IS NOT NULL;
- 확인: UPDATE 수와 같다(배포 뒤 새 가입이 있으면 그만큼 더)
- 결과: 1103 Harold 실행 = SET · UPDATE 0(S0 ④ 0행과 같음 · 옮길 카페24 가입일 없음)

> C98-DML-2 · 배포 뒤 · 빈 칸 채우기(이른 값만) · 되돌리기 = 채운 행만 되돌리는 블록은 그때 따로(배포 뒤 새 가입 행과 가른다)

```sql dml:C98-DML-2
SET lock_timeout = '3s';
UPDATE customers
   SET joined_at = (custom_fields->>'cafe24_join_date')::timestamptz
 WHERE custom_fields ? 'cafe24_join_date'
   AND custom_fields->>'cafe24_join_date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[+-][0-9]{2}:[0-9]{2}$'
   AND (joined_at IS NULL OR joined_at > (custom_fields->>'cafe24_join_date')::timestamptz);
```

### C98-S1 · 여정 · 자동마케팅 핵심 처방 실측(배포 뒤 · 테스트계정 · 직원 시트)
- 카드: C98
- 단계: 사후
- 선행: C98-DDL-1 · C98-DDL-2 · C98-DML-1 · 코드 배포 · C96-DDL-2A · C96-DDL-2B
- 기대: ① 배포 뒤 첫 회차 새 PID ERROR 0 · 운영 경보 journey-pause-notice-ddl 0 ② 직원 지시문(설계서 §6 · 엑셀) 전 시트 기대 결과 그대로 ③ 첫 5분 = C98-S0 ③ 수만큼 멈춤 안내 · journeys.pause_notice_for 찍힘
- 확인: 로그 줄 · 그 시각 SQL 하나씩(docker 한 줄) · 직원 시트 결과
- 결과:

### C99-S0 · 두 문 회사 구매 처방 사전 실측(배포 앞 · 설계서 docs/2026-11-03-two-door-purchase-design.md §9)
- 카드: C99
- 단계: 사전
- 선행: 없음
- 기대: ① 두 문 회사 수(몰 결제 사실(netPurchaseSql · 표식 없는 옛 결제 포함)과 원장 행이 둘 다 있는 회사 · Harold 「지금 없어」 = 0 · 0 이 아니면 그 회사는 배포 직후 전환 패스가 센다) ② §6 새 칸 두 개 information_schema 0행(customers.summary_source · companies.two_door_since) ③ 가입 근거 길에 쓰는 기존 칸(sync_logs.sync_type · mode · completed_at · error_message · success_count · total_count · company_integrations.provider · status) 이름 · 형
- 확인: 결과 그대로(SQL = 그 창에서 docker 한 줄씩)
- 결과: 1104 Harold 실행 = ① 0(두 문 회사 없음 = 배포 직후 전환 패스 대상 0) · ② 0행(두 칸 모두 새 칸) · ③ 8줄 기대 그대로(company_integrations.provider · status = character varying · sync_logs.completed_at = timestamp with time zone · error_message = text · mode · sync_type = character varying · success_count · total_count = integer)

### C99-DDL-1 · customers.summary_source(두 문 회사 원본 요약 값 · 설계서 §4 T1 · §6) · ★ 배포 앞
- 카드: C99
- 단계: DDL
- 선행: C99-S0
- 의미 바꿈: 아니오(빈 칸 추가 · 표 다시 쓰기 0 · 옛 코드는 읽지 않는다 · 새 코드는 칸이 없으면 고객 쓰기 = 503 DB_MIGRATION_PENDING · 반드시 배포 앞 · 확인 출력 뒤 push)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'summary_source';
- 확인: summary_source · jsonb · YES 한 줄
- 결과: 1104 Harold 실행 = SET · ALTER TABLE · 확인 한 줄 기대 그대로(summary_source · jsonb · YES)

> C99-DDL-1 · 배포 앞 · 빈 칸 추가(표 다시 쓰기 0) · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C99-DDL-1
SET lock_timeout = '3s';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS summary_source jsonb NULL;
```

### C99-DDL-2 · companies.two_door_since(한 번 두 문이면 계속 · 설계서 §4 T1 · §6) · ★ 배포 앞
- 카드: C99
- 단계: DDL
- 선행: C99-S0
- 의미 바꿈: 아니오(빈 칸 추가 · 옛 코드는 읽지 않는다 · 새 코드는 칸이 없으면 고객 · 구매 쓰기 = 503 DB_MIGRATION_PENDING · 반드시 배포 앞)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'companies' AND column_name = 'two_door_since';
- 확인: two_door_since · timestamp with time zone · YES 한 줄
- 결과: 1104 Harold 실행 = SET · ALTER TABLE · 확인 한 줄 기대 그대로(two_door_since · timestamp with time zone · YES)

> C99-DDL-2 · 배포 앞 · 빈 칸 추가 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C99-DDL-2
SET lock_timeout = '3s';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS two_door_since timestamptz NULL;
```

### C99-S1 · 두 문 회사 구매 처방 실측(배포 뒤 · 두 문 시험 계정 · 직원 시트 14 ~ 19)
- 카드: C99
- 단계: 사후
- 선행: C99-DDL-1 · C99-DDL-2 · 코드 배포
- 기대: ① 배포 뒤 새 PID ERROR 0(42703 · 42P08 0) ② 전환 패스 로그 = 두 문 회사 0(S0 ① = 0 이면) ③ 직원 시트 14 ~ 19 기대 결과 그대로 ④ 납품 고객사 연결 뒤 = 원본 누계(summary_source.totals)와 두 문 합 대조 SQL 결과 · ⑨-1 겹침 비율 Harold 보고
- 확인: 로그 줄 · 그 시각 SQL 하나씩(docker 한 줄) · 직원 시트 결과
- 결과: 1104 Harold 출력 = ① 재시작(02:55:57) 뒤 에러 로그 0줄 · 출력 로그 오류 · SQL 오류 코드 0 → 기대값 같음 ② [TwoDoorPass] 시작 줄 02:56:11 · 회사 셈 줄 0(S0 ① = 0) → 기대값 같음 ③ 직원 시트 14 ~ 19 = 남음 ④ 납품 고객사 연결 뒤 = 남음

### C102-S0 · 여정 · 자동마케팅 구조 결함 0 사전 실측(배포 앞 · 설계서 docs/2026-11-04-c102-structural-zero-design.md §5)
- 카드: C102
- 단계: 사전
- 선행: 없음
- 기대: ① 표식 없는 옛 결제가 결제 아닌 상태로 덮인 구매 사건(G2 · 회사별) = 0 이면 되살릴 것 없음 ② 음수 금액 원장 행 · 그 고객 수(G1 · 회사별) = 0 이면 옛 계산 보정 없음 ③ 미래 날짜 원장 행(G6 · 회사별) ④ 최근 구매일이 미래인 고객(G6 · G8 · 회사별) ⑤ 최근 3일 고객 없는 원장 행(G7 · 회사별) ⑥ 잇기 조회 계획(⑤ 가장 큰 회사 id 로 · 읽기만 · 색인 idx_purchases_company_created_id 범위 · 실행 시간) — ① ~ ④ 가 0 이 아니면 그 회사 · 수를 설계서 §5 에 적고 보정 길을 그 데이터로 정한다(일괄 다시 셈 = 원본 소유 칸을 덮으므로 금지 · Codex 2R)
- 확인: 결과 그대로(SQL = 설계서 §5 ① ~ ⑥ · 읽기만 · 서버 창에서 하나씩)
- 결과: 1104 Harold 실행 = ① 0 rows(덮인 옛 결제 없음 → 되살릴 것 없음 · 기대값 같음) · ② 0 rows(음수 금액 원장 행 없음 → 옛 계산 보정 없음 · 기대값 같음) · ③ 0 rows(미래 날짜 원장 행 없음 · 기대값 같음) · ④ 0 rows(최근 구매일이 미래인 고객 없음 = G8 지금 크기 0 · 기대값 같음) · ⑤ 1 row = 682956b7-37a3-46b5-9868-b63011bda47b 10행(최근 3일 고객 없이 온 원장 행 · 배포 뒤 그 회사 다음 원장 적재 때 같은 번호 고객이 있으면 이어짐) · ⑥ 실행 0.794 ms · idx_purchases_customer(customer_id IS NULL · 전체 고객 없는 행 501 = 그 회사 10 + 거름 491) → idx_customers_phone · 이어질 행 0(그 10행 번호 = 지금 고객 없음 = 배포 직후 잇기 0) → 사전 실측 끝 · 보정 없음

### C102-S1 · 여정 · 자동마케팅 구조 결함 0 실측(배포 뒤 · 직원 시트 20 ~ 23 · docs/2026-11-04-c102-staff-sheet.xlsx)
- 카드: C102
- 단계: 사후
- 선행: C102-S0 · 코드 배포
- 기대: ① 배포 뒤 새 PID ERROR 0(42703 · 42883 · 42P08 0) ② 직원 시트 20 ~ 23 기대 결과 그대로(23 = 두 문 시험 계정 · 싱크 시험 에이전트)
- 확인: 로그 줄 · 직원 시트 결과
- 결과: 1104 Harold 출력 = ① 재시작(07:33:08 · ee1166a6) · (08:32:38 · d7e3061f G8) 뒤 에러 로그 0줄 · 출력 로그 오류 · SQL 오류 코드 0 · health 200 → 기대값 같음 · 화면 셋 기대대로 · ② 직원 시트 20 ~ 23 = 남음

### C101-S0 · 같은 번호 수신동의 사전 확인(배포 앞 · 설계서 docs/2026-11-03-sync-duplicate-phone-consent-design.md §5)
- 카드: C101
- 단계: 사전
- 선행: 없음
- 기대: 운영 고객 행 수신동의 NULL 수(공용 기본값이 「새로 넣은 행만」으로 바뀌면 이 행들은 업로드 · 화면이 동의 칸 없이 건드려도 동의로 안 채워진다 · 0 이 아니면 회사별 분포를 보고 정한다)
- 확인: SELECT COUNT(*) FROM customers WHERE sms_opt_in IS NULL;
- 결과: 1104 Harold 실행 = 0(대기 행 없음 · 공용 기본값 「새로 넣은 행만」 바꿈의 지금 고객 영향 0)

### C101-DDL-1 · 세대 표 셋(sync_consent_passes · sync_consent_stage · sync_consent_marks · 설계서 §5 · 3-2 ①) · ★ 배포 앞
- 카드: C101
- 단계: DDL
- 선행: C101-S0
- 의미 바꿈: 아니오(새 표 · 옛 코드는 읽지 않는다 · 1.7.6 에이전트가 세대를 시작하기 전까지 비어 있다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name FROM information_schema.tables WHERE table_name IN ('sync_consent_passes','sync_consent_stage','sync_consent_marks') ORDER BY 1;
- 확인: 세 줄(sync_consent_marks · sync_consent_passes · sync_consent_stage)
- 결과: 1104 Harold 실행 = SET · CREATE TABLE 3 · CREATE INDEX 2 · 확인 세 줄 기대 그대로

> C101-DDL-1 · 배포 앞 · 새 표 셋(운영 표 다시 쓰기 0 · sync_agents 참조 = 짧은 잠금) · 되돌리기 = DROP TABLE 세 줄(1.7.6 이 쓰기 전)

```sql ddl:C101-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS sync_consent_passes (
  pass_id        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id       uuid        NOT NULL REFERENCES sync_agents(id) ON DELETE CASCADE,
  company_id     uuid        NOT NULL,
  started_at     timestamptz NOT NULL DEFAULT now(),
  state          text        NOT NULL DEFAULT 'collecting' CHECK (state IN ('collecting','collected','applying','done','abandoned','retiring')),
  load_batches   integer[]   NOT NULL DEFAULT '{}',
  prev_pass_id   uuid,
  publish_cursor text,
  finished_at    timestamptz
);
CREATE INDEX IF NOT EXISTS sync_consent_passes_agent ON sync_consent_passes (agent_id, state);
CREATE INDEX IF NOT EXISTS sync_consent_passes_company ON sync_consent_passes (company_id, state, started_at);
CREATE TABLE IF NOT EXISTS sync_consent_stage (
  pass_id     uuid    NOT NULL REFERENCES sync_consent_passes(pass_id) ON DELETE CASCADE,
  phone       text    NOT NULL,
  any_false   boolean NOT NULL DEFAULT false,
  any_true    boolean NOT NULL DEFAULT false,
  any_unknown boolean NOT NULL DEFAULT false,
  PRIMARY KEY (pass_id, phone)
);
CREATE TABLE IF NOT EXISTS sync_consent_marks (
  company_id      uuid        NOT NULL,
  phone           text        NOT NULL,
  refusal_seen_at timestamptz,
  raise_since     timestamptz,
  PRIMARY KEY (company_id, phone)
);
```

### C101-DDL-2 · sync_releases.company_id(회사 하나에만 거는 원격 릴리스 · 설계서 3-2 ⑩) · ★ 배포 앞
- 카드: C101
- 단계: DDL
- 선행: C101-DDL-1
- 의미 바꿈: 아니오(빈 칸 추가 · NULL = 지금 릴리스 그대로 · 옛 코드는 읽지 않는다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'sync_releases' AND column_name = 'company_id';
- 확인: company_id · uuid · YES 한 줄
- 결과: 1104 Harold 실행 = SET · ALTER TABLE · company_id · uuid · YES 한 줄 · 같은 명령에 DDL-1 세 표 기본 키 확인(passes = pass_id · stage = pass_id, phone · marks = company_id, phone) 기대 그대로

> C101-DDL-2 · 배포 앞 · 빈 칸 추가(표 다시 쓰기 0) · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C101-DDL-2
SET lock_timeout = '3s';
ALTER TABLE sync_releases ADD COLUMN IF NOT EXISTS company_id uuid NULL;
```

### C101-S1 · 같은 번호 수신동의 거부 우선 실측(배포 뒤 · 설계서 docs/2026-11-03-sync-duplicate-phone-consent-design.md §8-1)
- 카드: C101
- 단계: 사후
- 선행: C101-DDL-1 · C101-DDL-2 · 코드 배포
- 기대: ① 배포 뒤 새 PID ERROR 0(SQL 오류 코드 · `DB_MIGRATION_PENDING` · `MIXED_AGENT` 0) · health 200 · 슈퍼관리자 「Agent 버전 배포」 창에 「배포 대상」 칸 ② 엠티 1.7.6 설치 뒤 첫 고객 실행 = 그 에이전트 세대 패스 `done` · 409 `MIXED_AGENT` 0 · 판매 뷰 휴대폰 칸 ③ 직원 시트(설계서 §7 · 시트 1 업로드 · 시트 2 싱크) 기대 결과 그대로
- 확인: 로그 줄 · 화면 · ② = 엠티 설치 뒤 패스 상태 SQL(TROUBLESHOOTING §4 C101 줄) · 직원 시트 결과
- 결과: 1104 Harold 출력 = ① 서버 HEAD cae2cd7c · 새 프로세스 08:11:09 KST(dist 시각 뒤) · 에러 로그 0줄 · 출력 로그 SQL 오류 코드 · `DB_MIGRATION_PENDING` · `MIXED_AGENT` 0 · health 200 · 화면 「배포 대상」 칸 보임 → 기대값 같음 · 엠티 1.7.6 묶음 + 안내서 PDF = 1104 오전 발송(설계서 §8-1) · ② 엠티 설치 뒤 = 남음 · ③ 직원 시트 = 남음(엑셀 아직)

### C103-S0 · 1104 오류접수 처방 사전 확인(배포 앞 · 읽기만 · 설계서 docs/2026-11-05-intake-1104-fix-design.md §4)
- 카드: C103
- 단계: 사전
- 선행: 없음
- 기대: ① 뷰 customers_unified 에 기대는 다른 객체 0 ② 컨펌 행 중 superseded_at · objection_resolved_at 이 찍힌 행 0 · 0(쓰는 코드가 없던 칸)
- 확인: 아래 두 SQL 출력 그대로
- 결과: 2026-11-05 Harold 출력 · ① 0 · ② 0|0(기대와 같음)

> C103-S0 ① = SELECT count(*) FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid JOIN pg_class v ON v.oid = r.ev_class WHERE d.refobjid = 'public.customers_unified'::regclass AND v.relname <> 'customers_unified';
> C103-S0 ② = SELECT count(*) FILTER (WHERE superseded_at IS NOT NULL) AS superseded, count(*) FILTER (WHERE objection_resolved_at IS NOT NULL) AS resolved FROM invoice_confirmations;

### C103-DDL-1 · customers_unified 뷰에 joined_at(가입일 · FIELD_MAP 칸 = 뷰 칸 · 설계서 F6) · ★ 배포 앞
- 카드: C103
- 단계: DDL
- 선행: C103-S0 ① = 0 · C98-DDL-2(customers.joined_at · 1103 실행 끝)
- 의미 바꿈: 아니오(뷰 끝에 칸 하나 · 옛 코드는 이 칸을 읽지 않는다 · 지금 운영 고객 DB 엑셀 = 이 칸이 없어 실패 중 = 이 DDL 뒤 바로 낫는다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name FROM information_schema.columns WHERE table_name = 'customers_unified' AND column_name = 'joined_at';
- 확인: joined_at 한 줄
- 결과: 2026-11-05 Harold 실행 = SET · CREATE VIEW · 확인 joined_at 한 줄 기대 그대로(이 시각부터 고객 DB 엑셀 · 목록 · 필터의 「joined_at 칸 없음」 원인 해소 · 코드 배포 전)

> C103-DDL-1 · 배포 앞(배포 뒤여도 무해 · 앞이면 엑셀이 코드 배포 전에 낫는다) · 원문 = 운영 덤프(2026-10-27 · 해시 대조 같음) 정의 그대로 + 바깥 SELECT 끝 t.joined_at · 안쪽 SELECT customers.joined_at · 아래 UNION 끝 customers.joined_at · 되돌리기 = 남겨도 무해

```sql ddl:C103-DDL-1
SET lock_timeout = '3s';
CREATE OR REPLACE VIEW public.customers_unified AS
 SELECT t.id,
    t.company_id,
    t.phone,
    t.name,
    t.gender,
    t.birth_date,
    t.age,
    t.email,
    t.address,
    t.grade,
    t.points,
    t.store_code,
    t.registered_store,
    t.registered_store_number,
    t.registration_type,
    t.recent_purchase_amount,
    t.recent_purchase_store,
    t.total_purchase_amount,
    t.wedding_anniversary,
    t.is_married,
    t.sms_opt_in,
    t.custom_fields,
    t.is_opt_out,
    t.is_invalid,
    t.created_at,
    t.updated_at,
    t.source,
    t.birth_year,
    t.birth_month_day,
    t.region,
    t.total_purchase,
    t.last_purchase_date,
    t.purchase_count,
    t.is_active,
    t.recent_purchase_date,
    t.store_name,
    t.callback,
    t.store_phone,
    t.uploaded_by,
    t.rn,
    t.joined_at
   FROM ( SELECT customers.id,
            customers.company_id,
            customers.phone,
            customers.name,
            customers.gender,
            customers.birth_date,
            customers.age,
            customers.email,
            customers.address,
            customers.grade,
            customers.points,
            customers.store_code,
            customers.registered_store,
            customers.registered_store_number,
            customers.registration_type,
            customers.recent_purchase_amount,
            customers.recent_purchase_store,
            customers.total_purchase_amount,
            customers.wedding_anniversary,
            customers.is_married,
            customers.sms_opt_in,
            customers.custom_fields,
            customers.is_opt_out,
            customers.is_invalid,
            customers.created_at,
            customers.updated_at,
            customers.source,
            customers.birth_year,
            customers.birth_month_day,
            customers.region,
            customers.total_purchase,
            customers.last_purchase_date,
            customers.purchase_count,
            customers.is_active,
            customers.recent_purchase_date,
            customers.store_name,
            customers.callback,
            customers.store_phone,
            customers.uploaded_by,
            customers.joined_at,
            row_number() OVER (PARTITION BY customers.company_id, customers.phone, customers.name ORDER BY
                CASE
                    WHEN ((customers.source)::text = 'sync'::text) THEN 0
                    ELSE 1
                END) AS rn
           FROM public.customers
          WHERE ((customers.name IS NOT NULL) AND ((customers.name)::text <> ''::text))) t
  WHERE (t.rn = 1)
UNION ALL
 SELECT customers.id,
    customers.company_id,
    customers.phone,
    customers.name,
    customers.gender,
    customers.birth_date,
    customers.age,
    customers.email,
    customers.address,
    customers.grade,
    customers.points,
    customers.store_code,
    customers.registered_store,
    customers.registered_store_number,
    customers.registration_type,
    customers.recent_purchase_amount,
    customers.recent_purchase_store,
    customers.total_purchase_amount,
    customers.wedding_anniversary,
    customers.is_married,
    customers.sms_opt_in,
    customers.custom_fields,
    customers.is_opt_out,
    customers.is_invalid,
    customers.created_at,
    customers.updated_at,
    customers.source,
    customers.birth_year,
    customers.birth_month_day,
    customers.region,
    customers.total_purchase,
    customers.last_purchase_date,
    customers.purchase_count,
    customers.is_active,
    customers.recent_purchase_date,
    customers.store_name,
    customers.callback,
    customers.store_phone,
    customers.uploaded_by,
    1 AS rn,
    customers.joined_at
   FROM public.customers
  WHERE ((customers.name IS NULL) OR ((customers.name)::text = ''::text));
```

### C103-S1 · 1104 오류접수 처방 실측(배포 뒤 · 직원 시트 24 ~ 29 · docs/2026-11-05-c103-staff-sheet.xlsx)
- 카드: C103
- 단계: 배포 뒤
- 선행: 코드 배포 · C103-DDL-1
- 기대: 직원 시트 24 ~ 29 전 항목 「맞음」 · 배포 뒤 에러 로그에 joined_at 칸 없음 오류 0
- 확인: 시트 결과(날짜 · 계정 · 사람)
- 결과: 1105 부분 · 배포 뒤 에러 로그 joined_at 칸 없음 0(마지막 13:52:19 = DDL-1 앞 · Harold 출력) · 시트 28 ① 맞음(Harold 화면 엑셀 다운로드 받아짐) · 시트 24 ~ 27 · 28 ② · 29 대기

### C104-S1 · 같은 사실 = 같은 입력 실측(배포 뒤 · 직원 시트 30 ~ 32 · docs/2026-11-05-c104-staff-sheet.xlsx)
- 카드: C104
- 단계: 배포 뒤
- 선행: 코드 배포(DDL 0)
- 기대: 직원 시트 30 ~ 32 전 항목 「맞음」(A/B 칸 여정 켜기 · 혜택 넣기 안내 · 시작 카드 인원 + 등록 7일 안 빠진 수 · 미리 보기 「들어올 고객」) · 배포 뒤 에러 로그에 journeyEntryInputs · countJourneyTargetsWithGrace 오류 0
- 확인: 시트 결과(날짜 · 계정 · 사람) · 배포 뒤 에러 로그 grep
- 결과:

### C105-S0 · 여정 개별회신번호 규칙 바뀜 배포 전 실측(pull 뒤 · build 전 · 읽기만)
- 카드: C105
- 단계: 배포 전
- 선행: git pull
- 기대: packages/backend 에서 npx ts-node scripts/c105-s0-individual-callback-diff.ts · store 모드 켜진 · 멈춘 여정마다 「바뀜 없음 · 번호만 바뀜 · 발송 → 실패 · 실패 → 발송 · 멈춤 바뀜」 수(회사 고객 전원 상한 · 진행 중 부분 수) · 「발송 → 실패」 가 있으면 Harold 판단 뒤 build
- 확인: 출력 줄(번호 · 개인정보 0)
- 결과:

### C105-S1 · 범위 밖 다섯 실측(배포 뒤 · 직원 시트 33 ~ 37 · docs/2026-11-05-c105-staff-sheet.xlsx)
- 카드: C105
- 단계: 배포 뒤
- 선행: 코드 배포(DDL 0) · C105-S0
- 기대: 직원 시트 33 ~ 37 전 항목 「맞음」(혜택 기간 · 개별회신번호 · 재진입 인원 · 고객 목록 주소 숫자 · A/B 판마다 검사) · 배포 뒤 에러 로그에 INVALID_NUMBER_INPUT 이 나오면 주소 · 화면(생산자) 기록
- 확인: 시트 결과(날짜 · 계정 · 사람) · 배포 뒤 에러 로그 grep
- 결과:

### C106-S1 · 인앱 예시 갤러리 그림 만들기(배포 뒤 · 서버 스크립트 · AI 생성 원가)
- 카드: C106
- 단계: 배포 뒤
- 선행: 코드 배포(DDL 0 · **C105 와 한 배포 · Harold 1105 「다른세션 작업 끝나면 한번에 배포」** · routes/cdp.ts 에 C105 · C106 덩어리가 함께 있다) · 생성 원가 확인(설계서 docs/2026-11-05-inapp-poster-function-redesign-design.md §10-3)
- 기대: 그림 없는 장 14 → 0 · 실패 3번이면 멈춤 · 서빙본 미리 만들기(warm) · 새 인앱 메시지 입구 맨 위 「예시로 보고 시작」 카드 9개
- 확인: 스크립트 끝 줄(만듦 · 실패 · 남은 장) · 입구 화면
- 결과: ★ 1231 확인 = 이 단계는 실행된 적이 없었다(서버 폴더가 1231 00:19 C224-H1 때 처음 생김 · 옛 예시 파일 0). C224-H1 에서 새 id 여섯(일곱 장)만 만들어 갤러리 카드 9개 중 6개가 처음으로 보임 → 00:42 나머지 글 얹기 예시 셋(일곱 장 · Harold 「일곱 장 만들기」 · 약 1,500원)도 만듦 7 · 실패 0 · 주소 일곱 200 · 그림 눈으로 확인(글자 0 · 흠 0) = 열네 장 다 있음 · 재시작 없음 · 남은 = Harold 입구 화면 확인

### C106-S2 · 인앱 포스터 재구성 실측(배포 뒤 · 직원 시트 S1 1 ~ 15 · 설계서 §7)
- 카드: C106
- 단계: 배포 뒤
- 선행: 코드 배포 · C106-S1
- 기대: 시트 1 ~ 15 전 항목 「맞음」(16 = 팝폰 OTA 뒤) · 배포 뒤 에러 로그에 is_ad 칸 없음 오류 0(B-1105-3)
- 확인: 시트 결과(날짜 · 계정 · 사람) · 배포 뒤 에러 로그 grep
- 결과:

### C106-S3 · 팝폰 앱 계약 v4(선행 = 팝폰 미커밋 5파일 커밋 · 설계서 §3-11 · §10-5)
- 카드: C106
- 단계: 배포 뒤
- 선행: C106-S2 · 팝폰 커밋(Harold)
- 기대: 앱 코드(caps · 통짜 · 떠 있는 카드 · 띠 2종) → OTA → 실기기(안드로이드 · iOS) 확인 → 프론트 APP_CONFIRMED_CAPS 에 낱말을 넣는 배포
- 확인: 실기기 화면 · 시트 16
- 결과:

### C107-S1 · 브랜드메시지 · 알림톡 창 · 발송결과 · 통계 · 정산 실측(배포 뒤 · 직원 시트 38 ~ 48 · docs/2026-11-05-c107-staff-sheet.xlsx)
- 카드: C107
- 단계: 배포 뒤
- 선행: 코드 배포(DDL 0 · **C104 · C105 · C106 과 한 배포 · Harold 1105 「다른세션 작업 끝나면 한번에 배포」** · 배포 전 C105-S0 는 그 카드대로) · 설계서 docs/2026-11-05-brand-message-design.md §9 · §11
- 기대: 시트 38 ~ 48 전 항목 「맞음」(받는 사람 4칸 · 중복제거 · 휴대폰 꼴 대체 창 · SMS 90바이트 · 브랜드 + 문자 대체 발송 · 발송결과 아랫줄 · 대체 거르기 · 목록 엑셀 · 통계 엑셀 · 충전금 결과별 정산 줄 · 알림톡 같은 창 · 타겟추출 · 파일 칸 고르기 · 주소록) · 배포 뒤 에러 로그에 brandFallbackOpt080 · resolveBrandFallback · kakaoFallbackSpamItems · smsKakaoResultAgg 오류 0
- 확인: 시트 결과(날짜 · 계정 · 사람) · 배포 뒤 에러 로그 grep
- 결과:

### C107-G0 · 게이트웨이 번역 켜기 전 사전 실측(읽기만 · 설계서 §4 G5')
- 카드: C107
- 단계: 게이트웨이 배포 전
- 선행: 없음
- 기대: ① 한줄로 SMSQ 결과 칸 형식 = SMSQ_SEND_13 ~ 16 의 status_code 가 정수(int · 5자리 20000 ~ 59999 가 들어간다 · smallint 면 멈춤) ② 한줄로 에이전트(hanjul02 · hanjul03 · 그 밖 = 게이트웨이 agent_account 조회로 확정) 설정 = state_policy.mode final_result_only · result_policy.failure_code_source status_values.failed(설치 폴더 설정 파일 · 비밀값 줄 제외) ③ 게이트웨이 운영 표준 코드 표의 실패 · 숫자 있는 코드 수(시험 DB 244 와 비교 · 다르면 한줄로 라벨 생성 파일을 운영 표 기준으로 다시 만들지 판단)
- 확인: 세 출력
- 결과: 1106 Harold 출력 = ① SMSQ_SEND 표 138개 status_code 전부 int → 통과 ② hanjul01(/opt/bito-agent) · hanjul02 · hanjul03 · hanjul-04(/opt/bito-agent-hanjul-04) 전부 state_policy final_result_only · failure_code_source status_values.failed → 통과(켜기 = 그 줄을 gateway_report 로) ③ 운영 대역 코드 244 · 계열 4(시험 DB 와 같음 · 라벨 생성 파일 그대로) · 에이전트 넷 등록 · 활성 · **hanjul01 에 0708 「Agent별 결과코드 매핑」 71행(고객사 3 = 한줄로AI · sms 28 · lms_mms 43 · 표준 코드 숫자 그대로 · 성공 2 = 6 · 1000 · 실패 69)** — 실패 코드 다수가 한줄로 결과 표와 뜻이 다르다(LMSMMS_3004 단말 꺼짐 → 한줄로 3004 「스팸 차단」 · LMSMMS_3000 → 「메시지 형식 오류」 등) · 유형이 딱 맞아 대역 행보다 앞서 뽑힌다 → G4 검사를 「대역 아닌 실패 매핑이 켜져 있으면 멈춤」으로 바꿈 · hanjul01 = C107-G3 먼저

### C107-G1 · 게이트웨이 마이그레이션 100(DDL · 새 판보다 먼저 · 게이트웨이 런북 §3-3 「DDL 선적용 → 바이너리」)
- 카드: C107
- 단계: 게이트웨이 배포 전
- 선행: C107-G0 ①(status_code 정수)
- 기대: bito-gateway migrations/100_customer_failure_code.sql 을 .65 게이트웨이 DB 에 적용 · `agent_account.failure_code_policy`(기본 raw) · `report_queue.customer_code` · 함수 `customer_failure_code(text,bigint,text,text)` 생김 · 정책 기본 raw = 동작 변화 0 · lock_timeout 250ms 로 멈추면 그대로 다시
- 확인: `to_regprocedure('customer_failure_code(text,bigint,text,text)')` · 두 칸 information_schema 출력
- 결과: 1106 Harold .65 실행 = SET · ALTER TABLE · DO · ALTER TABLE · CREATE FUNCTION · COMMENT · 확인 출력 fn t · 칸 2 · 에이전트 21 중 raw 21 → 통과

### C107-G2 · 게이트웨이 새 판 배포(게이트웨이 런북 §2 check · build · §3-3 gateway · §4 새 PID ERROR 세기)
- 카드: C107
- 단계: 게이트웨이 배포
- 선행: C107-G1 · 게이트웨이 커밋(Harold)
- 기대: GW_CHECK_OK(로컬) · GW_BUILD_OK · GW_DEPLOY_OK · 새 PID ERROR 종류별 0(기동 직후 젬텍 reconnect 1 ~ 3 제외) · 기동 로그에 「고객 실패 코드 번역(100)이 없다」 없음 · 정책이 전부 raw 라 결과 코드 변화 0
- 확인: 마커 · journalctl 세기 출력
- 결과: 1106 = GW_CHECK_OK · GW_PG_CHECK_OK(1926) · 커밋 bff79a9 push(00b7a7e..bff79a9) · GW_BUILD_OK out/bito-gateway-bff79a9(sha256 7d8946da…8e9ede) · 00:37:28 GW_DEPLOY_OK gateway(재기동 전 SENDING 0 · 백업 deploy-backups/20261106-003728-gateway.heSzvw) · 150초 뒤 새 PID 2362541 = ERROR 0줄 · 9444 같은 PID · 규격연동 입구 시작 1 · 기동 검사 실패 줄 0 → 통과

### C107-G3 · hanjul01 기존 실패 매핑 69행 끄기(hanjul01 을 켤 때만 · 대표 판단 · 지우지 않음)
- 카드: C107
- 단계: 게이트웨이 배포 뒤
- 선행: C107-G2
- 기대: hanjul01 의 0708 「Agent별 결과코드 매핑」 중 실패 계열 표준 69행 is_active = FALSE(UPDATE 69 · 성공 2행 = 6 · 1000 은 그대로) · 콘솔 고객 코드 칸이 hanjul01 실패에서 그 코드 대신 대역(또는 전역 기본) 코드로 보인다 · 되돌리기 = 같은 조건으로 is_active = TRUE
- 확인: UPDATE 69
- 결과: 1106 Harold 승인(「그렇게해」) · .65 실행 = `NOTICE: C107-G3 UPDATE 69` · DO(조건 = hanjul01 · 활성 · 실패 계열 표준 · note 두 개 · 69 아니면 되돌리는 DO 블록)

### C107-G4 · 한줄로 에이전트 실패 코드 대역 행(에이전트 하나씩 · bito-gateway scripts/gw/customer-failure-codes-hanjul.sql)
- 카드: C107
- 단계: 게이트웨이 배포 뒤
- 선행: C107-G2
- 기대: 에이전트마다 출력 한 줄 = band_codes · rows_band 244 · rows_other = 대역 밖 행 수(hanjul01 = 71 · 그 밖 0) · 대역 아닌 실패 매핑이 켜져 있으면 · 겹침 · 없는 에이전트면 멈춤(넣은 것 없음)
- 확인: 출력 줄
- 결과: 1106 hanjul02 = INSERT 0 244 · `hanjul02 | 244 | 244 | 0` · COMMIT / hanjul01(G3 뒤) = INSERT 0 244 · `hanjul01 | 244 | 244 | 71`(꺼 둔 69 + 성공 2) · COMMIT / hanjul03 = INSERT 0 244 · `hanjul03 | 244 | 244 | 0` · COMMIT / hanjul-04 = INSERT 0 244 · `hanjul-04 | 244 | 244 | 0` · COMMIT → 넷 전부 통과

### C107-G6 · 번역 켜기 · 에이전트 설정 바꿈(에이전트 하나씩 · 설계서 §4 G6)
- 카드: C107
- 단계: 게이트웨이 배포 뒤
- 선행: C107-G4(그 에이전트) · C107-G0 ②
- 기대: ① `UPDATE agent_account SET failure_code_policy = 'mapped', updated_at = NOW() WHERE agent_id = '<에이전트>';` (UPDATE 1) ② 전환 조건 = `SELECT count(*) FROM report_queue rq WHERE rq.agent_id = '<에이전트>' AND rq.delivered = FALSE AND rq.customer_code IS NULL AND BTRIM(rq.result_code) <> '' AND BTRIM(rq.result_code) NOT IN ('0', '6', '0000', '1000', '1800', '7830', '7831', 'MS03');` 가 0(정책 전에 실린 실패 결과가 원 코드로 재전달되면 한줄로가 100 · 104 를 대기로 적는다) · 0 이 아니면 기다렸다 다시(설정을 바꾸지 않는다) ③ 그 에이전트 설정 `result_policy.failure_code_source: gateway_report` · 재시작(적재 0건일 때 · 한 대씩) ④ 실패 1건 실측 = C107-S2
- 확인: 각 출력
- 결과: 1106 hanjul02 ① UPDATE 1 ② raw_failures_pending 0 ③ .62 loading=0 · 82행 gateway_report · 00:49:15 재시작 · ACTIVE=active · Agent 1.0.32 · GW 연결 완료 · SMSQ_SEND_14 폴링 시작 · WARN journal active claim 복원(재시작 정상 복구 줄) / 나머지 셋 = Harold 「다 하면 되지」 → 한 명령에 묶음 · ① UPDATE 3 ② 네 대 전부 mapped · raw_failures_pending 0 ③ .62 loading=0 · bito-agent(hanjul01) 82행 · bito-agent-hanjul03 82행 · bito-agent-hanjul-04 81행 gateway_report · 00:51:48 · 00:51:59 · 00:52:09 재시작 · 셋 다 ACTIVE=active · GW 연결 완료 · SMSQ_SEND_13 · 15 · 16 폴링 시작(WARN = 내려가는 옛 프로세스의 연결 종료 · journal claim 복원) → 네 대 전부 통과 · 남은 = C107-S2

### C107-S2 · 실패 사유 실측(번역 켠 뒤 · 직원 시트 49)
- 카드: C107
- 단계: 게이트웨이 배포 뒤
- 선행: C107-G6(그 에이전트)
- 기대: 시트 49 = 발송 상세 결과 「카카오: 메시지를 발송할 수 없음」(「기타 오류」 아님) · 한줄로 SMSQ 그 행 status_code = 23018 · 게이트웨이 report_queue 그 행 result_code 3018 · customer_code 23018
- 확인: 시트 결과 · 두 조회 출력
- 결과: 1106 00:5x 사전 조회(.65 report_queue · 00:45 뒤 한줄로 네 대) = 성공 4행(hanjul02 · hanjul03 result_code 0 · customer_code 비어 있음 = 성공은 번역 안 함 · delivered t) · 실패 0행 → 번역 실측 전 · 시트 49(발송 시간대 실패 1건) 대기

### C108-H1 · 한줄로 배포(① 스팸 목록 · ② 청구 식 · 선불 친구 조각 · 화면 · ④ 손 목록 · 받는 쪽 먼저)
- 카드: C108
- 단계: 한줄로 배포(DDL 0 · 설계서 docs/2026-11-06-c107-followups-design.md §4 의 1)
- 선행: C107(11893902) · 커밋(Harold)
- 기대: 친구 칸(k_friend_yn)이 아직 없으니 청구 · 집계 = 종전 식(getFriendColumnTables = 빈 집합) · 이때부터 비친구 대상 브랜드 차감 문구에 「· 친구 W원」 조각(비친구 단가가 따로 있는 회사만) · 스팸 몰림 목록 = 결과 표 7 + 대역 5 · 관리 통계 시험 요약 = CT · 배포 뒤 에러 로그 0
- 확인: pm2 기동 · 에러 로그 · (선불 비친구 브랜드 차감이 생기면) 차감 설명 문구
- 결과: 1106 Harold tp-push(다른 세션 문서와 함께 · Harold 「함께 올리기」) · 서버 배포 Harold 「배포완료」

### C108-M1 · .62 MySQL SMSQ 친구 칸(비토 라인 12 ~ 16만 · root)
- 카드: C108
- 단계: 한줄로 배포 뒤 · 에이전트 설정 전
- 선행: C108-H1
- 기대: 실행 전 실측 ① 네 대 설정 이력 옮기기 꺼짐(archive) ② `SMSQ_SEND_1[2-6]_%` 이력 표 0 ③ MySQL 판(INSTANT 지원) → `ALTER TABLE SMSQ_SEND_N ADD COLUMN k_friend_yn varchar(1) NULL DEFAULT NULL, ALGORITHM=INSTANT`(N = 12 ~ 16 · lock_wait_timeout 2) · information_schema 확인 5행 · 되돌리기 = **칸은 남긴다**(에이전트 설정 `field_map.friend_yn` 만 되돌리면 칸에 새 값이 안 쓰인다) · 칸을 꼭 지워야 하면 에이전트 설정 되돌림 → 한줄로 재시작(친구 칸 표 목록 5분 캐시를 비움 · 남은 캐시가 없는 칸을 부르면 청구 · 정산 쿼리가 죽는다) → `ALTER TABLE … DROP COLUMN k_friend_yn`
- 확인: 실측 셋 · DDL 출력 · information_schema 5행
- 결과: 1106 사전 실측(Harold) ① 네 대 설정 history 절 없음 = 기본 꺼짐(config.go:474 기본값은 주기 · 묶음만 · archiver.go:78 꺼지면 바로 돌아옴) ② `SMSQ_SEND_1[2-6]` 표 = 12 · 13 · 14 · 15 · 16 다섯 개뿐(이력 표 0) ③ MySQL 8.4.8 · 친구 칸 0 → DDL(1106 11:3x Harold · root · -it 없이 비밀번호 read -s → --defaults-extra-file=/dev/stdin · 컨테이너 MYSQL_ROOT_PASSWORD 는 지금 비밀번호와 달라 거부) = 다섯 표 k_friend_yn varchar(1) YES → 통과

### C108-A1 · 에이전트 1.0.33 출고 · .62 네 대 교체 + field_map.friend_yn
- 카드: C108
- 단계: SMSQ 칸 뒤 · 게이트웨이 켜기 전
- 선행: C108-M1 · 게이트웨이 커밋 push(에이전트 빌드 = .65 deploy/build-agent.sh · 엔진 감사 설계서 §14-8 절차)
- 기대: 네 대 heartbeat 1.0.33 · 설정 `field_map.friend_yn: "k_friend_yn"` · 재시작(적재 0건 한 줄 조건) · 옛 게이트웨이 = 친구 값 빈 값이라 칸을 쓰지 않음(UPDATE 에 k_friend_yn 없음)
- 확인: 네 대 시작 로그(판 · GW 연결 · 폴링) · 설정 grep
- 결과: 선행 게이트 1106 Harold = check.sh GW_CHECK_OK · check.sh --pg GW_PG_CHECK_OK(관리 API 25 + 중간 모양 24 · Go 6패키지 · 통과 1940 · 건너뜀 0) · 게이트웨이 커밋 8e47013 push(파일 22 · 다른 세션 status/OPS.md · tools/generate_agent_environment_checklist_pdf.py 뺌) · ⚠ 1.0.32(2288d93) 뒤 Agent 변경이 함께 실린다 = 0929 속도 · 읽은 시각(58b5055) · 1031 발신프로필(c8ac27f) · 1105 설정 인코딩(290ab30) · C108 → 출고 = 엔진 감사 설계서 §14-8 전 절차(안내서 · 게시 · 승인 · canary) · **Harold 「오늘 밤 출고 준비」(1106)** · 준비 = 안내서 생성기 1.0.33 문장(카카오 발신프로필 키 선택 · 성능 표 poll_interval_min/max · 1.0.32 글 그대로 대조) · 카카오 문장은 템플릿 필수 유형(알림톡 · 브랜드 기본형)으로 좁힘 · Codex 1R · 2R approve(지적 0) · 안내서 v1.0.33 PDF sha256 07157371…93da · 7쪽 · CUSTOMER_DELIVERY_BOUNDARY_OK · DELIVERY_CONSISTENCY_CONTRACT_TEST_OK · AGENT_MANUAL 1.0.33 절 · 오늘 밤 순서 = ⓪ 사전 확인(.65 GW_SEND_CREDIT · agent_dispatch_profile 상한 · heartbeat 판 · 릴리스 목록 · 게시 폴더 / .62 네 대 field_map 자리) → ① 커밋 · push → ② .65 pull → ③ build 1.0.33 1.0.27 1.0.32 → ④ 레인 반입 → ⑤ 대시보드 검증 2 · 등록(승인 전) → ⑥ 안내서 scp → ⑦ 게시 · sha256sum -c → ⑧ 승인 → ⑨ .62 네 대 field_map.friend_yn 넣기(재시작 없음 · 1.0.32 는 모르는 키 = 경고만 · UnknownFieldMapKeys) → ⑩ rollout hanjul01 canary · 600초 · 나머지 셋 → ⑪ heartbeat 1.0.33 · 로그 → G0 · G1 · G2 · ⓪ .65 결과(1106 12:4x Harold) = GW_SEND_CREDIT 없음(off) · agent_dispatch_profile 상한 0행 → 1.0.33 동시 발송 = 설정 그대로 · heartbeat hanjul01 · 02 · 03 · hanjul-04 = 1.0.32 running(시험 bito-test-97 · 98 · 99 = 10월 멈춤 · 대상 밖) · 릴리스 최신 = 47 linux · 48 windows 1.0.32(09-27 11:50 승인) · 게시 폴더 1.0.32 = 안내서 짝 · 아카이브 2 · checksums 514B = 다섯 줄(agent-config.example.yaml 7661e296… = 저장소 deploy/agent/scripts 판 · 1.0.32 뒤 안 바뀜 · 안내서 PDF · PDF.sha256 · 아카이브 2) → 1.0.33 목록도 같은 다섯 줄 · Harold 「지금 해버려도」(1106 13시) → ①~⑨(빌드 nice · 등록 · 게시 · 승인 · 설정 넣기 = 재시작 0)는 지금 · ⑩ rollout(네 대 재시작) · G0~G2(게이트웨이 재시작 · DDL)는 밤 · ②③ 결과 = .65 HEAD 8e47013 · BUILD_AGENT_SERVER_OK 1.0.33 bootstrap 1.0.27 rollback_exact_from 1.0.32 source_digest 4fc1b43c…6d8c(nice 19) · ④ 레인 반입 18:48 = v133-linux · v133-windows 각 3파일(child 아카이브 · release-descriptor.json · .sig · ubuntu 600) · ⑤ 대시보드 아티팩트 검증 2 · 릴리즈 등록(Harold · 승인 전) · ⑥ 안내서 PDF 짝 scp → .65 /home/invito · ⑦ 게시 18:50 = PDF OK · 빌드 아카이브 2 OK · EXAMPLE_SAME · 다섯 줄 목록 514B sha256sum -c 5 OK · 관리 API 계정 ubuntu READ_OK 6 · root 644 · ⑧ 대시보드 릴리즈 승인(Harold · 게시 뒤) · ⑨ 앞 확인 = 네 대 표 하나씩(hanjul01 SMSQ_SEND_13 · 02 = 14 · 03 = 15 · hanjul-04 = 16 · 넷 다 M1 친구 칸 있음) · field_map 23행 · report_recv_time 36행(들여쓰기 4) · Agent 에 설정 다시 읽기 없음(fsnotify · SIGHUP 0) = 넣어도 rollout 재시작 때 처음 읽음 · ⑨ 결과(1106 19시 전 Harold) = 네 대 37행 friend_yn: "k_friend_yn" · 백업 agent-config.yaml.bak-c108-* · 재시작 0 · Harold 「발송량 체크해보고 아예 해버리자」 → ⑩ 지금(적재 0 조건) · ⑩ 앞 loading=0 · 네 대 active · 지난 15분 재시작 줄 0(rollout 전) · ⑩ 카나리 = hanjul-04 18:57:11 「비토 Agent 시작」 version 1.0.33 commit source:4fc1b43c · GW 연결 완료 edge.hanjulgw.com:9443 · 폴링 시작 SMSQ_SEND_16 · ERROR 0 · WARN = 옛 프로세스 끊김 두 줄뿐(friend_yn 모르는 키 경고 0) · 관찰 10분 뒤 General · ⑪ General 끝 = .65 heartbeat hanjul01 · 02 · 03 · hanjul-04 네 대 1.0.33(G2 명령 첫 줄 agents_1033=4 · 19:20) → 통과

### C108-G0 · 켜기 전 문(읽기 · .62 한줄로 DB)
- 카드: C108
- 단계: 게이트웨이 켜기 직전
- 선행: C108-A1
- 기대: C108-H1 배포 전에 차감한 예약 브랜드 캠페인 중 대상값이 친구가 아니고 아직 안 나간 것 = 0(있으면 그 발송이 끝난 뒤 켠다 · 선불 차감 문구에 친구 조각이 없어 한줄로는 차액이 없는데 게이트웨이만 친구로 정산하는 경계)
- 확인: 조회 출력
- 결과: 1106 19시 Harold .62 = campaigns send_channel kakao_brand · kakao_targeting I · F 아님 · sent_at 없음 · 종결 아님 = 0행 → 통과

### C108-G1 · 게이트웨이 마이그레이션 101(DDL · 새 판보다 먼저)
- 카드: C108
- 단계: 게이트웨이 배포 전
- 선행: C108-G0
- 기대: message_billing.friend_unit_price · friend_settled_at · settle_brand_friend_price(bigint,text) · prepare_dispatch_billing 스냅숏(prosrc 에 v_friend_unit_price) · lock_timeout 250ms(멈추면 그대로 다시) · 옛 판이 도는 동안 = 스냅숏만 쌓이고 정산 표식 없음 = 친구 값 빈 값(종전) · 적용 전 문 = 운영 prepare_dispatch_billing 본문이 070 판과 같다(md5(replace(prosrc, CR 빼고)) = 404e38ed5fdee23b2dc2bceea6e5a8a1 · 070 뒤 이 함수를 바꾼 마이그레이션 0 = 101 이 070 을 이어받음) · 적용 뒤 같은 식 = 915dfd0621a874fa43704cb592a63c30(101 판) · 시점 = rollout General 관찰 중에 함께(옛 게이트웨이 · 옛 Agent 와 섞여도 스냅숏만 쌓임 · 순서가 걸리는 것은 G2 = 네 대 1.0.33 뒤)
- 확인: 칸 둘 · 함수 · prosrc 확인 출력
- 결과: 1106 19시 Harold .65 = prod_pdb 404e38ed…(070 판과 같음) → BEGIN · SET · ALTER TABLE 2 · COMMIT · COMMENT 2 · CREATE FUNCTION 2 · COMMENT → 칸 friend_settled_at(timestamptz) · friend_unit_price(numeric) · settle_fn t · pdb_md5 915dfd06…(101 판) · snapshot t → 통과(잠금 시간 초과 0)

### C108-G2 · 게이트웨이 새 판 배포(켜기 · 런북 §2 check · build · §3-3 · §4 새 PID ERROR 세기)
- 카드: C108
- 단계: 게이트웨이 배포
- 선행: C108-G1 · 게이트웨이 커밋(Harold)
- 기대: GW_CHECK_OK · GW_PG_CHECK_OK · GW_BUILD_OK · GW_DEPLOY_OK · 기동 로그에 「브랜드 친구 단가 정산(101)이 없다」 없음 · 새 PID ERROR 종류별 0 · 이 판이 처리한 브랜드 성공부터 친구 정산
- 확인: 마커 · journalctl 세기
- 함께 실릴 것(1106 콜비서 진단 세션 요청 · **Harold 「함께 싣기」 1106 19시**): 비토 ac35d0a(부모 8e47013 · 로컬 · push 전) = migrations/102 customer_success_code(운영 1106 18:29 적용 · 101 과 겹치는 함수 0 = 101 은 prepare_dispatch_billing · settle_brand_friend_price · 102 는 customer_success_code) · 성공 코드 번역(정책 mapped + 성공 매핑 행 있을 때만 · 한줄로 네 대 행 없음) · 에이전트 코드 0 = 1.0.33 빌드와 무관 · 그 세션 18:29 ac35d0a 단독 배포는 C108 기동 점검(101 없음)에서 멈추고 deploy.sh 자동 복원(PID 2405466) · 배포 뒤 확인 = callbiseo-1 ~ 3 성공 결과 report_queue.customer_code 6(SMS) · 1000(LMS) · ⚠ 같은 날 젬텍 재매핑 DML 로 한줄로 네 대 대역 244 → 262(새 18) = 한줄로 대역 라벨(result-code-hanjul-band.generated.ts)에 없음 → 스팸 몰림 목록(R64 · 대역 제목 「스팸」)도 새 대역을 모름 = 별도 과제
- 결과: 1106 19시 로컬 = 커밋 16a7173(안내서 · 매뉴얼) push · 위로 ac35d0a · 8e47013 · check.sh bff79a9 = GW_CHECK_OK · --pg 1차 = GW_PG_CHECK_FAIL 1건 TestDispatcherStopCancelsNotifyBackoff(queue · 가짜 DB 단위 시험 · 멈춤 기한 200ms · 같은 실행의 최종 모양 판에서는 PASS 0.06s · 중간 모양 판에서 FAIL 0.20s · 파일 마지막 변경 09-29 = C108 · ac35d0a 무관 · 단독 300회 300 통과) · 통과 1943 · 빌드 1차 = 복제본이 /tmp 라 go.mod replace ../linkguard 없음으로 실패(산출물 0) · --pg 2차(19:12) = 같은 시험이 최종 모양 판에서 FAIL(통과 970 뒤 멈춤 · pipefail 로 빌드 안 감) · 패키지 단독(PG 없음) 5회 5 통과 · 실패 자리 = Go PG 시험이 패키지 여럿을 동시에 돌릴 때만 → 3차 = GOFLAGS=-p=1(패키지 차례로) = **GW_PG_CHECK_OK 통과 1944 · 건너뜀 0** · 깨끗한 복제본(~/projects 아래 · ../linkguard 옆) **GW_BUILD_OK out/bito-gateway-16a7173 · sha256 2df63bc8…2aa0** · deploy.sh sha256 62195b30…ff96(LF) · **배포 1106 19:20:50 Harold .65** = agents_1033=4(rollout General 끝) · 해시 둘 OK · 재기동 전 SENDING 0 · GW_DEPLOY_OK(백업 deploy-backups/20261106-192050-gateway.SrMtmt) · DEPLOY_RC 0 · 150초 뒤 PID 2417457 · 9444_SAME_PID 1 · SPEC_START 1 · SCHEMA_GATE_FAIL 0(101 · 102 기동 점검 통과) · ERROR 0줄 → 통과 · 남은 = 콜비서 성공 customer_code 6 · 1000 실측 · 첫 브랜드 친구 정산 · SMSQ k_friend_yn 실측(발송 쌓인 뒤) · S1 직원 시트 50 · 54 · 배포 직후 조회(1106 19:3x Harold) = 콜비서 결과 0행 · 친구 스냅숏 0행 = 표본 없음(검증 아님) → 1107 오전 같은 조회 다시 · 이 시험이 게이트 부하에서 떨어지는 것 = 별도 기록(BUGS 아님 · 게이트웨이 시험 결함)

### C108-S1 · 실측(직원 시트 50 ~ 54 · 운영 대조)
- 카드: C108
- 단계: 켠 뒤
- 선행: C108-G2
- 기대: 시트 50 ~ 53(마수동 전체 브랜드 1건 · 직원 본인 = 채널 친구) = 발송결과 예상 비용 = 친구 단가 · 차감이력 「결과별 단가 차액 환불」 = 비친구 − 친구 · 정산 미리보기 「브랜드메시지(친구)」 +1 · 게이트웨이 원장 `friend_adjust:` 1줄 · SMSQ 그 행 k_friend_yn = 'Y' · 시트 54 시험 발송 요약 대체 성공 = 성공 · ① 운영 대조 = 비토 라인 대역 스팸 코드 행이 생긴 캠페인의 스팸 수 0 아님
- 확인: 시트 결과 · 조회 출력
- 결과:

### C109-H1 · 한줄로 배포(보낼 수 없는 글자 판정 자리 전체 · 백엔드 + 프론트 · DDL 0)
- 카드: C109
- 단계: 한줄로 배포(DDL 0 · 새 칸 0 · 설계서 docs/2026-11-06-b1106-1-unsupported-char-design.md §8)
- 선행: C108(dd446c5d) · 커밋(Harold)
- 기대: 대행 검사 입구 반려 = 「검사 장비 문제」 3회 대신 test_failed 한 번 + 위치 안내(spam_rejected_chars · test_failed reason unsupported_chars) · 대행 접수 · 원스텝 · 메일 = 이모지 · 보이지 않는 글자 정리 + 알림(content_cleaned · recipients_cleaned 이력) · 막음 글자 = 위치 반려 · 안내 문자 = 정리 뒤 인증 라인 · 배포 뒤 에러 로그 0
- 확인: pm2 기동 · 에러 로그 · 운영 로그 `[SpamTestQueue] variant … 큐 등록 반려(보낼 수 없는 글자)` 줄이 나오면 그 건 진행 기록이 「보낼 수 없는 글자」 반려인지
- 결과: 1106 Harold tp-push c7b4ff35 · 서버 배포 Harold 「배포까지 완료」 · 확인 출력 = HEAD c7b4ff35 · pm2 online · created at 06:51:46Z · unstable 0 · 새 프로세스 뒤 에러 로그 0줄

### C109-S1 · 실측(직원 시트 55 ~ 64 · docs/2026-11-06-c109-staff-sheet.xlsx)
- 카드: C109
- 단계: 배포 뒤
- 선행: C109-H1
- 기대: 시트 55 ~ 64 전부 맞음(문장 원문 = 엑셀 · 진짜 함수로 뽑은 값)
- 확인: 시트 결과 · 다름이면 캡처
- 결과:

### C110-S1 · 피로도 켠 회사 수(사전 실측 · 설계서 D13)
- 카드: C110
- 단계: 사전 실측
- 선행: 없음
- 기대: 서버 셸 = docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT COUNT(*) FILTER (WHERE fatigue_cap_days IS NOT NULL AND fatigue_cap_max IS NOT NULL) AS fatigue_on, COUNT(*) AS companies FROM companies;"
- 확인: fatigue_on 수 = 서버 적재 확정 · 플래너 · 대행 · DM 에 피로도가 새로 먹는 회사 수
- 결과: 1107 Harold = fatigue_on 0 · companies 148 → 배포 뒤 서버 적재 확정 · 플래너 · 대행 · DM 에 피로도 상한이 새로 먹는 회사 0(D13 바뀜 대상 0)

### C110-S2 · 시험 회사 합성 번호 고객 수(실측 1건 · 직원 시트 준비)
- 카드: C110
- 단계: 사전 실측
- 선행: 없음
- 기대: 서버 셸 = docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT COUNT(DISTINCT regexp_replace(phone, '[^0-9]', '', 'g')) AS phones FROM customers WHERE company_id = 'c7c97996-19b3-4e4f-9c45-ce10deab257f' AND is_active = true AND COALESCE(phone, '') <> '';"
- 확인: phones ≥ 200 이면 시트 그대로 · 모자라면 시험 고객을 먼저 더한다(합성 번호)
- 결과: 1107 Harold = phones 3,668(≥ 200) → 직원 시트 S3 그대로

### C110-DDL-1 · 광고 관문(대조군 · 우선순위) 칸 · 제외 원장 · ★ 배포 앞
- 카드: C110
- 단계: DDL
- 선행: C110-S1
- 의미 바꿈: 아니오(칸 · 표 · 색인 추가만 · 한 트랜잭션 · 옛 코드는 새 칸 · 표를 읽지도 쓰지도 않는다 · 새 칸 기본 NULL = 회사 기능 꺼짐)
- 기대: 서버 셸에서 아래 블록(docker exec -i targetup-postgres psql -U targetup targetup -P pager=off 에 블록을 넘긴다) · 확인 = SELECT table_name, column_name FROM information_schema.columns WHERE (table_name = 'companies' AND column_name IN ('global_holdout_pct','global_holdout_since','campaign_holdout_pct','send_priority_order')) OR table_name IN ('ad_send_marks', 'ad_gate_failures') ORDER BY 1, 2;
- 확인: companies 4줄 · ad_send_marks 9줄 · ad_gate_failures 5줄
- 결과: 1107 Harold = BEGIN · SET · ALTER TABLE · CREATE TABLE · CREATE INDEX 5 · CREATE TABLE · CREATE INDEX · COMMIT · 확인 18줄(ad_gate_failures 5 · ad_send_marks 9 · companies 4) → 통과(터미널 에코가 겹쳐 보인 것은 붙여넣기 표시 · psql 출력 기준)

> C110-DDL-1 · 배포 앞 · 추가만 · 되돌리기 = 설계서 docs/2026-11-06-c110-effect-proof-priority-design.md §9 되돌리기 줄(새 코드를 내린 뒤에만)

```sql ddl:C110-DDL-1
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS global_holdout_pct smallint CHECK (global_holdout_pct BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS global_holdout_since timestamptz,
  ADD COLUMN IF NOT EXISTS campaign_holdout_pct smallint CHECK (campaign_holdout_pct BETWEEN 1 AND 30),
  ADD COLUMN IF NOT EXISTS send_priority_order text[];
CREATE TABLE IF NOT EXISTS ad_send_marks (
  id          bigserial PRIMARY KEY,
  company_id  uuid        NOT NULL,
  batch_id    uuid        NOT NULL,
  campaign_id uuid,
  branch      varchar(20) NOT NULL,
  kind        varchar(20) NOT NULL CHECK (kind IN ('global_holdout', 'priority', 'fatigue', 'campaign_holdout', 'campaign_treated', 'reserved')),
  phone       varchar(20) NOT NULL,
  send_day    date        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ad_send_marks_batch_phone_kind_day ON ad_send_marks (batch_id, phone, kind, send_day);
CREATE UNIQUE INDEX IF NOT EXISTS ad_send_marks_arm ON ad_send_marks (batch_id, phone) WHERE kind IN ('campaign_holdout', 'campaign_treated');
CREATE INDEX IF NOT EXISTS ad_send_marks_campaign ON ad_send_marks (campaign_id, kind) WHERE campaign_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ad_send_marks_reserved ON ad_send_marks (company_id, phone, send_day) WHERE kind = 'reserved';
CREATE INDEX IF NOT EXISTS ad_send_marks_phone ON ad_send_marks (company_id, phone, created_at);
CREATE TABLE IF NOT EXISTS ad_gate_failures (
  id         bigserial PRIMARY KEY,
  company_id uuid        NOT NULL,
  branch     varchar(20) NOT NULL,
  error      varchar(200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_gate_failures_company ON ad_gate_failures (company_id, created_at);
COMMIT;
```

### C110-H1 · 한줄로 배포(광고 관문 · 효과 증명 · 여정 대조군 결함 A ~ F · 백엔드 + 프론트)
- 카드: C110
- 단계: 한줄로 배포
- 선행: C110-DDL-1 · 커밋(Harold) · ★1107 Harold 「배포 너무 자주 하지 말고」 = 로드맵 3순위가 닫히면 그 묶음과 한 배포
- 기대: 설계서 docs/2026-11-06-c110-effect-proof-priority-design.md · ★1107 C113 D23 정정 = 미가입 · 새 기능을 안 켠 회사의 발송 = HEAD 그대로(피로도 = 그 입구의 HEAD 블록 그대로 · 서버 적재 확정 · 플래너 · 대행 · DM 에 피로도 새로 0) · 새 기능 = 요금제를 쓰고 켠 회사만
- 확인: pm2 기동 · 에러 로그 · 기동 뒤 첫 광고 발송 로그에 「C110-DDL-1 전」 경고가 없어야 함(있으면 DDL 이 안 들어간 것)
- 결과: 1107 Harold = 배포 1(4ffe7988 · C112 · C113 과 한 창) · 서버 pull · 백엔드 · 프론트 build:safe · pm2 reload · online ↺60 · unstable 0 · 에러 로그 reload 뒤 0줄 · ad-send-gate 줄 0(「C110-DDL-1 전」 경고 0) · 적재 중 캠페인 0 → 서버 단계 통과 · 남은 = 첫 광고 발송 뒤 같은 줄 세기 · 직원 시트 C110-S3 · 23:27 restart --update-env(원장 restart-env) · online ↺61 · 에러 로그 0줄

### C110-S3 · 실측(직원 시트 · 설계서 §11 · 실측 1건 = 시험 회사 200명 · 20%)
- 카드: C110
- 단계: 배포 뒤
- 선행: C110-H1 · C110-S2
- 기대: 설계서 §11 1 ~ 10 전부 맞음 · 실측 = 원장 campaign_holdout N · campaign_treated 200 − N · 큐 적재 = 200 − N · 차감 = 적재 수 × 단가
- 확인: 시트 결과 · 다름이면 캡처
- 결과:

### C112-S0 · 키트 로고가 있는 회사 수(사전 실측 · 설계서 D13 기존 동작 바뀜 대상)
- 카드: C112
- 단계: 사전 실측(읽기만)
- 선행: 없음
- 기대: 서버 셸 = docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT COUNT(*) FILTER (WHERE jsonb_typeof(brand_kit) = 'object' AND NULLIF(btrim(brand_kit->>'logo_url'), '') IS NOT NULL) AS kit_logo, COUNT(*) FILTER (WHERE jsonb_typeof(brand_kit) = 'string') AS string_kits, COUNT(*) AS companies FROM companies;"
- 확인: kit_logo = 배포 뒤 다음 생성부터 포스터에 로고가 얹혀 나오는 회사 수 · string_kits 가 0 이 아니면 그 회사 키트도 로고를 읽는다(읽기 CT 가 문자열을 풀어 읽는다 · 설계서 D4)
- 결과: 1107 Harold = kit_logo 1 · string_kits 0 · companies 148 → 다음 생성부터 포스터에 로고가 기본으로 얹히는 회사 1

### C112-H1 · 한줄로 배포(이미지 스튜디오 브랜드 로고 층 · 백엔드 + 프론트 · DB 변경 0)
- 카드: C112
- 단계: 한줄로 배포 = **C110-H1 과 한 배포**(★1107 Harold 「배포 너무 자주 하지 말고」 · 로드맵 합의 배포 1 = C110 + 3순위)
- 선행: C112-S0 · 커밋(Harold)
- 기대: 설계서 docs/2026-11-07-c112-studio-brand-logo-design.md · 새 주소 POST /api/image-studio/layers · /logo/read · /save 에 layers(없으면 지금 그대로) · 새 폴더 uploads/studio-logos(처음 쓸 때 생긴다 · 설정 변경 0)
- 확인: pm2 기동 · 에러 로그 · 스튜디오 포스터 하나 만들어 결과 카드에 로고 줄이 보이는지(키트 로고 없는 회사 = 「브랜드 키트에 로고가 없어요」)
- 결과: 1107 Harold = 배포 1(4ffe7988 · 위와 같은 창) · online · 에러 로그 reload 뒤 0줄 → 서버 단계 통과 · 남은 = 스튜디오 포스터 결과 카드 로고 줄 = 직원 시트 C112-S1 · 23:27 restart --update-env(원장 restart-env) · online ↺61 · 에러 로그 0줄

### C112-S1 · 직원 시트(설계서 §7 1 ~ 8)
- 카드: C112
- 단계: 배포 뒤
- 선행: C112-H1
- 기대: 설계서 §7 1 ~ 8 전부 맞음(크레딧 = 생성 2 만 · 로고 바꾸기 0 · 저장본 = 카드에 보이던 그대로)
- 확인: 시트 결과 · 다름이면 캡처
- 결과:

### C113-S0 · 대조군 · 우선순위를 저장한 회사 수(사전 실측 · 읽기만)
- 카드: C113
- 단계: 사전 실측(읽기만)
- 선행: 없음
- 기대: 서버 셸 = docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT count(*) FILTER (WHERE global_holdout_pct IS NOT NULL OR global_holdout_since IS NOT NULL OR campaign_holdout_pct IS NOT NULL OR send_priority_order IS NOT NULL) AS set_rows, count(*) AS companies FROM companies;" → set_rows 0
- 확인: set_rows 0 = 배포 뒤 모든 회사가 옛 길(HEAD 발송 그대로)로 시작 · 0 이 아니면 그 회사의 요금제부터 본다(미가입이면 D1 이 관문을 끈다)
- 결과: 1107 Harold = set_rows 0 · companies 148 → 배포 뒤 모든 회사가 옛 길(HEAD 발송 그대로)로 시작 · 대조군 · 우선순위 칸을 저장한 회사 0

### C113-H1 · 한줄로 배포(C110 · C112 구조체크 처방 25건 · 두 길 · 백엔드 + 프론트 · DB 변경 0 · ENV 0)
- 카드: C113
- 단계: 한줄로 배포 = **C110-H1 · C112-H1 과 한 배포**(배포 1)
- 선행: C113-S0 · 커밋(Harold · C110 + C112 + C113 경로 지정)
- 기대: 설계서 docs/2026-11-07-c113-structure-fix-design.md · 미가입 · 직접발송만 쓰는 회사 = HEAD 와 글자 그대로(직접 동기 · 건수 미리보기 · 서버 적재 확정 · 예약 변경 · 수신자 삭제 · 취소 · 응답 · 큐 · 차감) · 새 주소 POST /api/image-studio/logo/use · /logo/read 응답 = 후보(키트 쓰기 0)
- 확인: pm2 기동 · 에러 로그 · 미가입 시험 계정 직접발송 10명 응답 문장에 「대조군」 · 「우선순위」 0 · 설정에 「효과 측정 대조군」 칸 없음
- 결과: 1107 Harold = 배포 1(4ffe7988 · 위와 같은 창) · online · 에러 로그 reload 뒤 0줄 · ad-send-gate 줄 0 → 서버 단계 통과 · 남은 = 미가입 시험 계정 직접발송 응답 문장 · 설정 화면 = 직원 시트 C113-S1 · 23:27 restart --update-env(원장 restart-env) · online ↺61 · 에러 로그 0줄

### C113-S1 · 직원 시트(설계서 §7 1 ~ 14)
- 카드: C113
- 단계: 배포 뒤
- 선행: C113-H1
- 기대: 설계서 §7 1 ~ 14 전부 맞음
- 확인: 시트 결과 · 다름이면 캡처
- 결과:

### C111-S0 · 배포 전 운영 확인(읽기 · .65 게이트웨이 DB)
- 카드: C111
- 단계: 배포 전(읽기만)
- 선행: 커밋(Harold) · check.sh · --pg
- 기대: ① provider_result_code_map 리포트 유형 = 'any' 뿐(104 전 · 'any' · 'ack' 밖 행이 있으면 접수 실패에서 그 행이 빠지는지 설계로 되돌아간다) ② 실패를 번역하는 mapped 에이전트(정책 mapped + 실패 고객 행 1 이상) = 한줄로 네 대뿐(콜비서 = 실패 고객 행 0) ③ 그 네 대의 숫자 아닌 활성 실패 행 = 0(104 문 ②)
- 확인: 조회 출력(명령 = 배포 시작 때 하나씩)
- 선행 결과(1106 Harold 노트북): 게이트웨이 커밋 50f666b(39 파일 · 콜비서 세션 status 5 · tools 1 제외) · check.sh 1차 = API 3건 실패(agent-install-bundle · reconcile-verify-script · zip-writer · 셋 다 `AssignProcessToJobObject: (87)` · EXIT 3) → 같은 창에서 진짜 python3(`/c/Users/ceo/AppData/Local/Python/bin`)를 PATH 앞에 두면 셋 다 통과(스토어 별칭 python3 를 띄우는 연속 호출에서 남 · 이번 코드 무관) → `PATH=… PYTHON_BIN=python check.sh` = GW_CHECK_OK · `GOFLAGS=-p=1 … --pg` = GW_PG_CHECK_OK 1952 · 건너뜀 0 · push 16a7173..50f666b
- 결과: 1106 Harold .65 = ① 리포트 유형 any 593 한 줄 → 통과 ② 한줄로 네 대 = 실패 262 · 숫자 아님 0 · 대역 262 → 통과 · **콜비서 세 대 = 실패 고객 행 80 씩(숫자 아님 0 · 대역 0) = 설계 전제(성공만)와 다름** → 5-a 실측 = 80 행 전부 에이전트 전체(all) · 코드 = QTmsg 번호(SMS_0011 → 11 · LMSMMS_3006 → 3006 …) · V9000 · V2000 · V2500 · V2600 · V2700 · V2800 행 없음 · 세 대 같은 82 행(성공 6 · 1000 포함) → 104 문 ① · 감사 CODE 가 한줄로 대역 규칙을 모든 번역 에이전트에 요구해 콜비서에서 멈춤 · 경보 → 처방(Harold 「제대로」) = 문 ① = 옛 표준(미분류 V9000 + 같은 원시 코드의 리포트 행 표준 전부)을 번역하던 에이전트만 대상 표준 행 요구 · 감사 CODE = 미분류 V9000 을 번역하는 에이전트만 · 실 PG 사례 둘 · 감사 PG 사례 둘 · 게이트웨이 새 커밋 필요(push 전 check · --pg)

### C111-G1 · 게이트웨이 마이그레이션 103(표준 코드만 · 동작 변화 0)
- 카드: C111
- 단계: 게이트웨이 DB
- 선행: C111-S0
- 기대: standard_result_code 18 행 추가(V2850 · V9150 · KAKAO 16) · 매핑 행 0 · 함수 그대로 · 적용 안 DO 확인 통과
- 확인: 적용 출력 · SELECT count(*) FROM standard_result_code WHERE standard_code IN (18) = 18
- 결과: 1107 Harold .65 = 서버 소스 사본 pull 1차 실패(`.git/objects` 안 root 소유 35 = 예전 root git 흔적) → `.git` 안 root 소유만 invito 로 · 작업 트리 root 소유 = C108 에이전트 산출물(`deploy/agent`) + 소스 4 파일 → 소스 4 만 invito 로(산출물 손대지 않음) · 가드(`deploy/agent` 밖 root 소유 0) 뒤 pull 8e47013..a1c7f6f Fast-forward · 103 `--single-transaction` = INSERT 0 18 · DO · added_18 = 18 · mapping_rows_104 = 0 → 통과

### C111-G2 · 한줄로 네 대 대역 DML 다시(scripts/gw/customer-failure-codes-hanjul.sql · 에이전트 하나씩)
- 카드: C111
- 단계: 게이트웨이 DB
- 선행: C111-G1
- 기대: 대마다 새 표준 18 의 대역 행 추가(있는 행 그대로 · ON CONFLICT DO NOTHING) · 「대역이 아닌 실패 매핑」 멈춤 0 · 104 문 ①이 볼 에이전트 전체 숫자 행 = 104 대상 실패 표준 전부
- 확인: 대마다 적용 출력 · 대역 행 수(262 → 280)
- 결과: 1107 Harold .65 = 네 대 각각 SELECT 280 · INSERT 0 18 · DO · COMMIT · band_rows 280 × 4(hanjul01 rows_other 71 = C107 때 끈 0708 행 · 성공 행) → 통과

### C111-G3-0 · 104 미리 돌리기(운영 · 끝을 ROLLBACK 으로 · 바뀌는 것 0)
- 카드: C111
- 단계: 게이트웨이 DB(읽기와 같음 · 한 트랜잭션 · ROLLBACK)
- 선행: C111-G2
- 기대: 서버 소스의 104 파일 끝 `COMMIT;` 을 `ROLLBACK;` 으로 바꿔 흘린다 → 첫 줄 문 통과(콜비서 · 한줄로 네 대 · 출력에 RAISE 없음) · 마지막 ROLLBACK · 뒤 확인 = result_code_report_key 없음 · 매핑 행 note '104 결과코드 매핑(1106)' 0. 문이 멈추면 출력의 에이전트:표준 목록으로 정한다(콜비서 = 카카오 실측 · 행 추가 여부)
- 확인: 출력 · 뒤 확인 조회
- 결과: 1107 Harold .65 = 1차 미리 돌리기 = 문 ① 멈춤 · 콜비서 세 대 × KAKAO_3000_UNEXPECTED · V2000 · V2800 · V2850(옛 표준 = 같은 숫자의 젬텍 lms_mms 2000 · 2001 · 2002 · 3000 · 4000 · 9001 행 표준을 콜비서가 번역) · 운영 변화 0(fn_absent t · rows_104 0) → 콜비서 요청 실측 = callbiseo-3 sms 6건(1106)뿐 · 카카오 0 · Harold 「장문 · 단문만 · 카카오 아예 안 씀」 → 콜비서 세 대 × 네 표준 에이전트 전체 행 '9999' 명시(note 'C111 콜비서 SMS · LMS 전용(카카오 0 · 1106 실측) = 9999 명시 · 104 전후 같은 결과' · INSERT 0 12 · 행 없음 = 9999 와 같은 값) → 2차 미리 돌리기 = DO · INSERT 0 60 · DO · CREATE FUNCTION · COMMENT · CREATE FUNCTION · DROP TABLE · ROLLBACK · fn_absent t · rows_104 0 → 통과

### C111-L1 · 운영 대역 표 → 한줄로 라벨 파일 대조
- 카드: C111
- 단계: 게이트웨이 DB 읽기 → 로컬
- 선행: C111-G2
- 기대: 운영 게이트웨이 DB 에서 gen-result-code-hanjul-band.mjs 의 BAND_SQL 을 COPY TO STDOUT 으로 뽑아 --tsv 로 다시 만든 파일 = 커밋된 생성 파일(280 · 줄 같음 · diff 0). 다르면 그 파일로 바꿔 H1 에 싣는다
- 확인: 줄 수 · diff 출력
- 결과: 1107 Harold .65 = 운영 BAND_SQL(btrim 제목) COPY 280 줄 · md5 a90cb2f2bd10e277fae140c92d2e619e = 커밋할 라벨 파일의 표(band_1106.tsv)와 같음 → 통과

### C111-H1 · 한줄로 배포(대역 라벨 280 · 라벨 없는 대역 경보 · DDL 0)
- 카드: C111
- 단계: 한줄로 배포(적재 0 조건 재시작)
- 선행: C111-L1 · 커밋(Harold)
- 기대: 새 대역 코드(52850 · 59150 · 2xxxx 16 · 운영에서 빠졌던 18)가 화면에 글로 보인다 · 스팸 몰림 목록에 40052 · 40053 · 기동 뒤 에러 로그 0 · 감시 로그에 「대역 라벨 없음 통지」가 나오면 그 코드로 L1 다시
- 확인: pm2 기동 · 에러 로그
- 결과: 1107 Harold = 한줄로 경로 지정 커밋 6d04f394(8 파일 · C110 섞인 넷 뺌 · pre-push 시험 통과) push c7b4ff35..6d04f394 · .62 pull Fast-forward · 백엔드 build:safe · loading=0 → pm2 reload targetup-backend · online · created at 2026-11-07T00:04:56Z · unstable 0 · 에러 로그 0줄 → 통과

### C111-G3 · 게이트웨이 마이그레이션 104(매핑 · 열쇠 함수 · customer_failure_code 다시 · 첫 줄 문)
- 카드: C111
- 단계: 게이트웨이 DB
- 선행: C111-H1 · C111-G3-0 통과
- 기대: 첫 줄 문 통과(멈추면 출력의 에이전트:표준 목록을 G2 로 채우고 다시 · 적용 0) · 매핑 행 = m104_rows 전부 활성 · 사후 대조 통과 · result_code_report_key(4 인자) · customer_failure_code 본문 = 100 + 열쇠 두 줄 · 엔진 재시작 0(같은 이름 · 같은 인자)
- 확인: 적용 출력 · 함수 · 행 수 확인
- 결과: 1107 09:07:04 Harold .65 = INSERT 0 50 · INSERT 0 10 · DO(문) · INSERT 0 60 · DO(사후 대조) · CREATE FUNCTION · COMMENT · CREATE FUNCTION · DROP TABLE · COMMIT · key_fn t · rows_104 60 · 함수 100 안 열쇠 호출 2 · 2분 뒤 게이트웨이 ERROR 0 · 적용 뒤 결과 hanjul02 12 건 전부 고객 코드 번역(9999 0 · 원 코드 0) → 통과

### C111-G4 · 관리 API + 대시보드(런북 §3-1 · §3-2)
- 카드: C111
- 단계: 게이트웨이 관리 API · 대시보드 배포
- 선행: C111-G3(API 가 result_code_report_key 를 부른다 · 104 전이면 조회가 깨진다)
- 기대: 메시지 이력 · 공개 API · 웹훅 · 통계 실패 표 정상(새 PID 에러 0) · 정합성 감사 CODE 항목 경보 0 · 대시보드 13 화면 쪽 번호 · 결과코드 엑셀 받기
- 확인: 런북 확인 줄 · 에러 로그
- 결과: 1107 Harold = 관리 API 14 파일(§3-1-b · 폴더 하나 업로드 · ALL_HASH_OK · GW_DEPLOY_OK 14 = 신규 pagination.js 1 · 교체 13 · 롤백 0 · 09:15:41 ~ 09:16:11 · API_UPLOAD_CLEAN · 150 초 뒤 새 PID 2503159 ERROR 0) · 대시보드(§3-2 · build 52 files · manifest ac4ea6e8a4f9 · 서버 검증 52 · 52 · manifest · deploy.sh 일치 · GW_DEPLOY_OK dashboard · exit 0 · 백업 deploy-backups/20261107-092249) → 통과(업로드 정리 = 다음)

### C111-S1 · 실측(직원 시트 65 ~ 67 · 운영 대조)
- 카드: C111
- 단계: 배포 뒤
- 선행: C111-G4
- 기대: 시트 65 ~ 67 전부 맞음 · 운영 대조 = G3 뒤 휴머스온 접수 실패(원장 접수 코드 = 리포트 코드 = 4000 류) 건의 report_queue.customer_code = 대역(52000 등 · 9999 아님) · 한줄로 화면 라벨 = 「발송: 요청 형식 오류」 류
- 확인: 시트 결과 · 조회 출력
- 결과:

### C114-H1 · 한줄로 배포(로드맵 V2 · 인앱 결함 수정 · 할인 템플릿 8종 · 글자 바닥 · 백엔드 + 프론트 + SDK 서빙 파일 · DDL 0 · ENV 0)
- 카드: C114
- 단계: 한줄로 배포
- 선행: 커밋 b374ed44(Harold · 53 경로 · 다른 세션 문서 4 뺌) → push
- 기대: 설계서 docs/2026-11-08-c114-roadmap-v2-design.md · 새 주소 GET /api/cdp/inapp/webview(CSP connect-src none) · backend/sdk-serving 네 폴더 = renderInAppForHost 포함 · caps 없는 옛 앱 = 숨기던 모양(통짜 · 2장 이상 카드 · 띠)도 내려감(띠 = 글 줄) · 스튜디오 「할인 포스터」 탭 · 미가입 · 직접발송만 = 변화 0
- 확인: 서버 HEAD · pm2 기동 · 에러 로그 → 웹뷰 주소 응답 헤더 → 서빙 SDK 파일 → 팝폰(지금 설치판 · caps 없음)에서 테스트계정 헬로윈파티 노출
- 결과: 1108 Harold = 서버 pull · build:safe 둘 · reload → HEAD b374ed44(2026-11-08 07:59:40 +0900) · targetup-backend online ↺62 · 에러 로그 0줄 → 서버 단계 통과 · 남은 = 웹뷰 헤더 · 서빙 SDK · 팝폰 노출 · ★같은 확인 중 Harold 지적 셋(제작 화면 여백 · 장면 힌트 안내 · 할인 템플릿이 제품 지정형) = C114 보정 · 웹뷰 주소 = HTTP 200 · text/html · CSP default-src none · script-src self + nonce · connect-src none(설계 K9 와 같음) · X-Content-Type-Options 두 줄(무해 · 기록만) · 서빙 SDK v0.3.11 = renderInAppForHost 1 · 남은 = 팝폰 노출(기기)

### C114-S1 · 할인 예시 그림(배포 뒤 · OpenAI · 장당 약 $0.067 × 8)
- 카드: C114
- 단계: 배포 뒤
- 선행: C114-H1
- 기대: scripts/discount-template-samples.ts --save = 할인 8종 예시 저장 · 세트 템플릿 샘플 확인
- 확인: 스크립트 출력 · 갤러리 카드
- 결과: 1108 Harold = 8장 생성(GPT · C118-H2 결과 줄) → 세트 업종 섞임 · 브랜드 이름 반려 → C119 에서 8종 보편화 + 24장 다시 생성(C119-H1 결과 · `_log.txt` 「실제엔진=openai · 예시 저장」 24줄) · 갤러리 눈 확인(Harold 1108)

### C114-P1 · 팝폰 웹뷰 호스트(스토어 빌드 · OTA 아님)
- 카드: C114
- 단계: 배포 뒤
- 선행: C114-H1 · react-native-webview 접목 관문(네트워크 · 비밀값 · 자동 실행 증거 · Harold 동의)
- 기대: 팝폰 인앱 폴더 커밋 · 설치 · 스토어 빌드 → caps=webview · 모든 모양 그대로
- 확인: 새 판 설치 기기에서 통짜 · 카드 · 띠 노출
- 결과:

### C116-H1 · 한줄로 배포(인앱 구워 보내기 · 백엔드 + 프론트 + SDK 서빙 파일 · DDL 0 · ENV 0)
- 카드: C116
- 단계: 한줄로 배포
- 선행: 커밋 ca7c99cd(Harold · 35 경로 · C117 파일 뺌) → push
- 기대: 설계서 docs/2026-11-08-c116-inapp-bake-design.md · caps 없는 옛 앱 = 새 모양(틀 · 띠 · 통짜 · 카드)이 구운 그림으로 내려감 · 그림 맞춤 ?fit=inapp(1:1 + 안전 칸) · 바로가기 · 오늘 하루 보지 않기 · 닫기 = 앱 버튼 그대로 · caps 보내는 앱 · 미가입 · 직접발송만 = 변화 0
- 확인: 서버 HEAD · pm2 기동 · 에러 로그 → 테스트계정 헬로윈파티 다시 게시 한 번 → 서버 uploads/inapp/<회사>/bake-*.json · jpg 생김 → 팝폰(지금 설치판)에서 잘림 없이 새 모양 · 바로가기 동작
- 결과: 1108 Harold = 서버 pull · build:safe 둘 · reload → HEAD ca7c99cd(2026-11-08 13:05:29 +0900) · targetup-backend online ↺66 · unstable 0 · 에러 로그 0줄 → 서버 단계 통과 · 굽기 = 팝폰 열람 요청으로 13:19:01(1310ms) · 13:19:28(930ms · 통짜 포스터 카드로 고친 뒤 새 열쇠) 3장씩 · jpg 셋 + json 생김 · 팝폰 = 포스터 통째(잘림 0) · ★Harold 「이렇게 밖에 안된다」 = 편집기 모습(가운데 카드 · 1/3 · 카드 안 버튼)이 아니라 바닥 시트 · 원인(설치판 소스맵 = 지금 InAppBottomSheet.tsx 와 같음) = 2장 이상은 바닥 시트 캐러셀 서랍 하나뿐 · 가운데 모달은 한 장만 → 그릇은 앱이 정함 · 처방 대기
### C117-H1 · 한줄로 배포(오류접수 다섯 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C117
- 단계: 한줄로 배포
- 선행: 커밋 da9baa11(Harold · C117 경로 28 · 인앱 · 다른 세션 문서 뺌) → push
- 기대: 설계서 docs/2026-11-08-c117-intake-five-design.md · 여정 A/B 칸 스팸 검사 · 켜기 통과 · 브랜드 인증번호 칸 0 · 대체 발송 화면 겹침 0 · 스크롤 · 이름 칸 · 통계 대상 이름 · 수신번호별 친구 / 비친구 · 미가입 · 직접발송만 = 변화 0
- 확인: 서버 HEAD · dist 표식(withFriendYnField · 「번호 · 이름 검색」) · pm2 기동 · 에러 로그 → 직원 지시문 1 ~ 15(로드맵 묶음 끝 시트)
- 결과: 1108 Harold = 서버 pull · build:safe 둘 · reload → HEAD da9baa11(2026-11-08 13:34:41 +0900) · 백엔드 dist 표식 3 · 프론트 dist 표식 1 · targetup-backend online ↺67 · unstable 0 · 에러 로그 0줄 → 서버 단계 통과 · 직원 확인 대기

### C116-H2 · 한줄로 배포(C116-B 옛 연동 앱 출력 공통 규칙 · 백엔드 + 프론트 + SDK 서빙 파일 · DDL 0 · ENV 0)
- 카드: C116
- 단계: 한줄로 배포
- 선행: C116-H1 · 커밋 c70830be(Harold · 33 경로 · 다른 세션 파일 뺌) → push
- 기대: 설계서 docs/2026-11-08-c116b-inapp-universal-output-design.md · caps 없는 앱 = 구운 그림이 정사각 최종본(어두운 무대 위 카드 · 흰 귀퉁이 0 · 흐림 0) · 대체 그림 주소 ?fit=inapp&fr=2 · 편집기 「구버전 앱 모습」 = 같은 모습 · 관리 화면 앱 연동 안내 = 정사각 · 가운데 80% 문장 · caps 있는 클라이언트 · 미가입 · 직접발송만 = 변화 0
- 확인: 서버 HEAD · pm2 기동 · 에러 로그 → 팝폰 실행 한 번 → 서버 bake-*.jpg 새 열쇠 생김(정사각) → 팝폰 두 번째 실행에서 무대 위 카드 · 잘림 0
- 결과: 1108 Harold = 서버 pull · build:safe 둘 · reload → HEAD c70830be(2026-11-08 14:58:22 +0900) · online ↺68 · unstable 0 · 에러 로그 0줄 → 서버 단계 통과 · 굽기 = 15:08:19 · 15:08:53 · 15:09:33 세 열쇠 1400×1400 · 팝폰 = 무대 위 카드 · 잘림 0 · ★Harold 품질 반려(어두운 무대 위 작은 그림 · 「저딴 퀄리티」) → C118(스튜디오 인앱용 정사각 + 여백 0)

### C118-H1 · 한줄로 배포(이미지 스튜디오 용도별 제작 + 앱 채널 모양 넷 + 인앱용 그림 여백 0 · 백엔드 + 프론트 + SDK 서빙 파일 · DDL 0 · ENV 0)
- 카드: C118
- 단계: 한줄로 배포
- 선행: C116-H2 · Codex 구현 3R approve · 커밋 5fc2d527(Harold · 48 경로 · 다른 세션 파일 뺌) → push
- 기대: 설계서 docs/2026-11-08-c118-studio-per-use-inapp-app-design.md · 스튜디오 「만들기」 = 「어디에 쓸 그림인가요?」 넷 · 고른 수 × 2크레딧 · 인앱용 = 정사각 · 영구 이름 `.full.` · 만드는 중 안내 = 흰 카드 · 앱 채널 모양 = 넷 · 인앱용 그림 = 옛 연동 앱에 여백 0(통짜 = 원본 ?fit=inappfull&fr=1 · 사진 위 글 = 굽기 판 3) · [반영] 뒤 「앱 화면 준비됨」 · 웹 채널 · 미가입 · 직접발송만 = 변화 0
- 확인: 서버 HEAD · pm2 기동 · 에러 로그 → 스튜디오 인앱용 1장 실제 생성(약 $0.07 · 승인됨) → 영구 파일 이름 `.full.` → 앱 채널 통짜 포스터 게시 → 팝폰 완전히 껐다 켜기 = 그림 칸에 꽉 · 어둠 0
- 결과: 1108 Harold = pull 이 서버 작업 사본 packages/backend/src/routes/image-studio.ts(544행 주석에 │ 한 글자 · 동작 무관)에 막힘 → 그 파일 checkout 뒤 pull → HEAD 5fc2d527(2026-11-08 17:25:05 +0900) · build:safe 둘 · reload → targetup-backend online ↺70 · created at 2026-11-08T08:36:43Z · unstable 0 · reload 뒤 에러 로그 0줄(남은 줄 = 16:13 엑셀 암호 파일 업로드 · 그 전 것) · 서버 사본 packages/sdk-js/package-lock.json 수정 = 그대로 둠 → 서버 단계 통과 · 인앱용 실제 생성 1장(Harold · 할인 템플릿 · 정사각 확인) · 실사용 시험 접수 6건 → C118-H2

### C118-H2 · 한줄로 배포(C118 실사용 시험 보정 6건 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C118
- 단계: 한줄로 배포
- 선행: C118-H1 · Codex 설계 2R · 구현 3R approve · 커밋 b05a4dca(Harold · 21 경로 · 다른 세션 파일 뺌) → push
- 기대: 설계서 §10 · 스튜디오 만드는 중 안내 = 「인앱 메시지용 포스터를 만들고 있어요」(여러 장 = 「N장 중 i번째」) · 결과 로고 = 꺼진 채 · 할인 템플릿 인앱 = 글 자리 「위(고정)」 · 장 목록 줄마다 빼기 · 앱 가운데 팝업 · 하단 시트 = 미리보기 원본 비율 · 잘리는 사진이면 안내 창 · 디자인 탭 안내 줄 · 웹 채널 · 포스터 · 미가입 · 직접발송만 = 변화 0
- 확인: 서버 HEAD · pm2 기동 · 에러 로그 → 스튜디오 만드는 중 안내 줄 · 로고 꺼짐 → 인앱 편집기 장 목록 빼기 → 앱 채널 포스터 → 가운데 팝업 바꾸기 = 세로 사진이면 안내 창
- 결과: 1108 Harold = 서버 pull · build:safe 둘 · reload → HEAD b05a4dca(2026-11-08 19:24:11 +0900) · targetup-backend online ↺71 · created at 2026-11-08T10:29:54Z · unstable 0 · reload 뒤 에러 로그 0줄(남은 줄 = 16:13 엑셀 암호 파일 · 그 전 것) → 서버 단계 통과 · 화면 = 만드는 중 안내 · 로고 꺼짐 확인(Harold) · 할인 8종 예시 GPT 생성(C114-S1 · Harold) = 세트 업종 섞임 · 브랜드 이름 → C119

### C121-H1 · 한줄로 배포(인비토 합성 데이터 v3 1층 · 백엔드만 · DDL 0)
- 카드: C121
- 단계: 한줄로 배포
- 선행: Codex 설계 3R · 구현 3R approve · 커밋(Harold · 5 경로 · 다른 세션 파일 뺌) → push
- 기대: 설계서 docs/2026-11-10-synthetic-company-realism-design.md · 인비토(허용 목록 · 시연 아님)만 v3 · 시연 회사 v2 그대로 · 실제 고객사 변화 0 · ENV 넣기 전 = 매장 갈래만 v3(다음 07:00 tick) · 온라인 갈래 꺼짐
- 확인: 서버 HEAD · pm2 기동 · 에러 로그 · 기동 로그 「합성 데이터 워커 시작(매일 07:00 KST 이후 1회 · 키 2개 · 자사몰 키 0개)」
- 결과: 1110 Harold = push · 서버 pull · 백엔드 build:safe · pm2 reload → HEAD d7a97ce5(2026-11-10 13:00:22 +0900) · src grep pushRealismOnline 2 · targetup-backend online ↺80 · unstable 0 · 13:09:26 「합성 데이터 워커 시작(매일 07:00 KST 이후 1회 · 키 2개 · 자사몰 키 0개)」 · 재기동 뒤 에러 로그 0줄 → 서버 단계 통과 · 매장 갈래 v3 = 다음 07:00 tick 부터(C121-S1)

### C121-A1 · 인비토 자사몰 키 쓸 수 있나(요금제 활성 유료 · 월 자사몰 호출 한도 · K10)
- 카드: C121
- 단계: 배포 뒤
- 선행: C121-H1
- 기대: 서버 셸 한 줄(읽기만) = 인비토 회사의 plans.plan_code · 활성 유료 판정(ACTIVE_PAID_PLAN_WHERE) · plans.cdp_events_per_month · 이번 달 cdp_api_call_log 합 · 하루 약 330 사건 + 회원 잇기 = 한 달 약 1만 2천 호출이 한도 안
- 확인: 활성 유료 t · 한도 ≥ 이번 달 합 + 15,000 이면 C121-ENV-1 로 · 아니면 멈추고 Harold 판단
- 결과: 1110 Harold 서버 출력 = plan_code STAFF · subscription_status paid · active_paid t · monthly_limit NULL(무제한) · used_this_month 0 · has_cdp_key f · app_ids 0 → 통과 · 같은 출력 users = mobile admin · gwchae · sgbaek · suran user(인앱 메뉴 = 관리자만 · 담당자 403 · routes/cdp.ts 1295 · 1391)

### C121-ENV-1 · SYNTHETIC_CDP_KEYS(인비토 자사몰 키 · 합성 데이터 온라인 갈래)
- 카드: C121
- 단계: ENV
- 선행: C121-A1 · 인비토 자사몰 키 발급(화면 「자사몰 연동」 /cdp-settings · 비밀은 화면 1회 표시) · 등급 서열 등록은 뺌(1110 Harold 「등급순서 그런 거 자체가 없다」 = 여는 자리 0 · 등급 상승 여정을 켤 때 필요 · 데이터 층은 등급 서열 없이 돈다)
- 의미 바꿈: 예(인비토에 자사몰 방문 · 상품 조회 · 담기 · 결제 시작 · 주문이 10분마다 쌓인다 · 하루 약 330 사건 · 약 5 주문 · 비어 있으면 온라인 갈래 꺼짐 = 지금 동작)
- 기대: 「hjl_키:sk_비밀」 한 쌍 · 비밀값(출력 금지)
- 확인: restart --update-env 뒤 기동 로그 「자사몰 키 1개」 · 10분 안에 「자사몰 합성 · 보냄 N · 미룸 M」 · 「자사몰 합성 전송 실패」 0줄
- 결과: 1110 Harold = 인비토 자사몰 키 발급(화면) → 서버 .env 저장 스크립트(꼴 hjl_ · sk_ 64자 · 퍼블릭키 회사 = c7c97996 · 시크릿 bcrypt 짝 대조 통과 · .env 백업) = 「저장됨 · SYNTHETIC_CDP_KEYS 줄 1개 · 값 길이 136」 · 1110 13:22 restart --update-env(적재 0건 확인 한 줄 · loading=0 · ↺81 online) → 13:22:54 「자사몰 키 1개」 · 13:23:54 매장 회차 시연 35 · 35 · 46(v2 그대로) · 인비토 새 고객 0 · 재구매 51 · 구매 100(같은 날 재실행 = 구매 전 쓰기 0 · 13:10 과 같은 값) · 13:27:31 「자사몰 합성 · 보냄 600 · 미룸 179」 · err = 「2026-11-03 미전송 350건 = 7일 창 밖」 1줄(첫 켬 안내) · 실패 0 · 자사몰 연동 화면 「자체 호스팅 / 그 외 자사몰 · 연결됨」(source sdk 24시간 집계) → 통과

### C121-S1 · 실측(배포 다음 날 07:00 뒤)
- 카드: C121
- 단계: 사후
- 선행: C121-H1 (C121-ENV-1 뒤면 온라인 포함)
- 기대: 인비토 = 그날 매장 구매 줄 수 · 한 방문 평균 줄 수 2.6 ~ 3.2 · 덧붙인 줄(demo-v3x) 있음 · 수량 전부 1 · 포인트 있는 고객 > 0 · 등급 4종 분포 · 수신거부 늘어남 · (ENV 뒤) cdp_events page_view · product_view · cart_add · checkout_start · purchase 각 > 0 · 같은 event_key 2행 이상 0
- 확인: 서버 셸 SQL(그날 안내) · 시연 회사(hanjulai) 그날 구매 행 키 = demo-v2 만

### C119-H1 · 한줄로 배포(할인 · 혜택 템플릿 24 · 배치 둘 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C119
- 단계: 한줄로 배포
- 선행: C118-H2 · Codex 설계 4R · 구현 2R approve · 커밋 f0e7ea30(Harold · 21 경로 · 다른 세션 파일 뺌) → push
- 기대: 설계서 docs/2026-11-08-c119-discount-templates-20-design.md · 할인 포스터 = 24종 · 이름 · 설명에 업종 말 0 · 「가격 할인 웜 우드」 · 왼쪽 글형 6 · 인앱 용도 = 배치대로 고정 표시 · 다른 트랙 · 미가입 · 직접발송만 = 변화 0
- 확인: 서버 HEAD · pm2 기동 · 에러 로그 → 예시 24장 = 서버 셸 `cd /home/administrator/targetup-app/packages/backend && /usr/bin/ts-node -T scripts/discount-template-samples.ts --save`(OpenAI · 약 $1.61 · 줄마다 실제엔진=openai · 예시 저장) → 갤러리 24장 = 제품 없는 빈 자리 · 「상품명」
- 결과: 1108 Harold = 서버 pull · build:safe 둘 · reload → HEAD f0e7ea30(2026-11-08 20:33:50 +0900) · targetup-backend online ↺72 · created at 2026-11-08T11:40:34Z · unstable 0 · reload 뒤 에러 로그 0줄(남은 줄 = 16:13 엑셀 암호 파일 · 그 전 것) → 서버 단계 통과 · 예시 24장 = Harold 실행 · `_log.txt` 「실제엔진=openai · 예시 저장」 24줄 · 실패 · 대체 0(장당 약 23 ~ 26초) · 갤러리 눈 확인(Harold 1108 「갤러리 전부 눈으로 확인」)

### C118-H3 · 한줄로 배포(모바일 DM 2:3 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C118
- 단계: 한줄로 배포
- 선행: C119-H1 · Codex 구현 2R approve · 커밋 a06e041b(Harold · 10 경로 · 다른 세션 파일 뺌) → push
- 기대: C118 설계서 §11 · 스튜디오 고르기 창 모바일 DM = 「세로 2:3」 · DM 용도 생성 그림 = 2:3 · DM 편집기 안 스튜디오 창 = 2:3 · DM 카탈로그 쪽 창에서 연 스튜디오 = 3:4(판 비율) · 자유 형태 = 3:4 그대로
- 확인: 서버 HEAD · pm2 · 에러 로그 → 스튜디오에서 모바일 DM 1장 생성(2크레딧) = 세로 2:3 · Gemini 대체 경로 2:3 = 미검증(대체가 날 때만)
- 결과: 1108 Harold = 서버 pull · build:safe 둘 · reload → HEAD a06e041b(2026-11-08 21:31:44 +0900) · targetup-backend online ↺73 · created at 2026-11-08T12:43:40Z · unstable 0 · reload 뒤 에러 로그 0줄(남은 줄 = 16:13 엑셀 암호 파일 · 그 전 것) → 서버 단계 통과 · 화면 = 고르기 창 모바일 DM 「세로 2:3」 · Harold 「체크완료」 · Gemini 대체 경로 2:3 = 미검증 그대로(대체가 날 때 확인)

### C122-DDL-1 · MySQL 커밋 기록 표 HANJUL_LOAD_CHUNK(root · 새 표 하나 · 기존 SMSQ 표 변경 0)
- 카드: C122
- 단계: DDL
- 선행: 없음(표가 없으면 새 코드는 옛 방식으로 돈다 = 순서 자유 · 1101 규칙대로 DDL 먼저)
- 의미 바꿈: 아니오(새 표만 · 큐 · 결과 표 변화 0 · smsuser 권한 = smsdb.* 스키마 단위라 따로 줄 것 없음)
- 기대: 접속 꼴 = SCHEMA.md MySQL 절 「DDL 접속」(비밀번호 화면 입력 · 명령 줄 노출 0) · 문장 = `CREATE TABLE IF NOT EXISTS HANJUL_LOAD_CHUNK (campaign_id varchar(50) NOT NULL, first_staging_id bigint NOT NULL, rows_read int NOT NULL, sms_loaded int NOT NULL DEFAULT 0, brand_loaded int NOT NULL DEFAULT 0, committed_at datetime DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (campaign_id, first_staging_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4` · 같은 출력에서 information_schema 확인
- 확인: `SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA='smsdb' AND TABLE_NAME='HANJUL_LOAD_CHUNK'` = 1행 InnoDB
- 결과: 1110 Harold 서버 출력 = CREATE TABLE IF NOT EXISTS 통과 · information_schema 「HANJUL_LOAD_CHUNK InnoDB」 1행 · smsuser 권한 = SCHEMA_PRIVILEGES 'smsuser'@'%' smsdb SELECT · INSERT · UPDATE · DELETE 넷(새 표 자동 상속) → 통과 · 새 방식 = 백엔드 엔진 확인 캐시(10분) 뒤부터

### C122-H1 · 한줄로 배포(여정 %변수% 통일 · 직접입력 9,999 상한 · 적재 이어 넣기 · 백엔드 + 프론트 · MySQL DDL 1 · ENV 0)
- 카드: C122
- 단계: 한줄로 배포
- 선행: C122-DDL-1 · Codex 여정 · 직접입력 6R approve · 적재 이어 넣기 설계 4R · 구현 2R approve · 커밋(Harold · 다른 세션 파일 뺌) → push
- 기대: 설계서 docs/2026-11-10-load-resume-design.md · 1만 건 묶음 = MySQL 트랜잭션 하나(끊기면 그 묶음 0 · 다시 시작 = 같은 묶음 PK 로 확정) · 여정 문안 = %고객명% 꼴만(Liquid 출구 변환) · 직접입력 창 9,999 넘으면 추가 잠금 + 파일등록 안내 · 미가입 직접발송 동작 변화 0(1만 건 이하 = 묶음 하나 = 옛 결과와 같음)
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → pm2 reload(dist 실행 · OPS 「★1110 운영 백엔드 = dist」) · 기동 에러 0 · dist grep queueTxReady ≥ 1 · 프론트 dist grep 「그보다 많은 명단은」 ≥ 1(앞 문구 「한 번에 넣을 수 있는 번호는」은 빌드 난독화가 문자열 표로 옮겨 grep 0 · 1110 로컬 빌드 확인)
- 결과: 1110 Harold = push · 서버 pull → HEAD 23ede51c(19:03:02 +0900) · 백엔드 build:safe(dist/utils/queue-load-tx.js 19:11:40 · app.js 19:11:44) · 프론트 build:safe(index.html 19:12:57) · pm2 재시작 19:12:58(같은 id 5 · Stopping → online · 「restarted because … exceeds」 줄 0) · 재시작 뒤 에러 로그 0줄(19:14 합성 데이터 안내 줄만) · 프론트 dist grep 「그보다 많은 명단은」 1 → 서버 단계 통과 · 재시작 전 적재 0건 확인 한 줄은 이번에 안내하지 않음(Harold 직접 진행 · 18:13:54 옛 복구 fac4d140 적재 32,634 / 32,634 = 18:03 강제 재시작 몫)

### C122-S1 · 실측(배포 뒤 첫 1만 건 넘는 직접발송 한 건)
- 카드: C122
- 단계: 사후
- 선행: C122-H1
- 기대: 그 캠페인 HANJUL_LOAD_CHUNK 줄 = 묶음 수만큼 생겼다가 종결 뒤 0 · campaigns 적재 수 = 큐 행 수 · 로그 「보류」 · 「사람 확인」 0
- 확인: 서버 셸 SQL(그때 안내 · smsuser 조회)
- 결과: (대기)

### C122-T1 · 직원 지시문(설계서 §6 · 배포 뒤 한 번)
- 카드: C122
- 단계: 사후
- 선행: C122-H1
- 기대: 설계서 §6 네 줄(인비토 회사 · 파일 3만 줄 예약 → Harold 30초 안 재시작(다른 회사 적재 0건 확인 한 줄 뒤) → 대상 30,000 · 적재 30,000 → 예약 취소 · 대기 0) + 직접입력 창 10,000 = 잠금 · 9,999 = 추가 + 여정 만들기 문안에 {{ }} 0 · %고객명% 만
- 결과: (대기)

### C123-P1 · 배포 전 실측(새 최솟값보다 짧게 저장된 재진입 여정 목록 · 읽기만)
- 카드: C123
- 단계: 배포 앞
- 선행: 없음
- 기대: 서버 셸 한 줄 = `SELECT co.company_name, j.name, j.status, j.trigger_event, COALESCE(j.reentry_cooldown_days,0) AS cd, j.auto_reentry_enabled AS auto FROM journeys j JOIN companies co ON co.id = j.company_id WHERE j.allow_reentry = true AND j.status IN ('active','paused','draft') AND ((j.trigger_event = 'customer.dormant' AND COALESCE(j.reentry_cooldown_days,0) < 7) OR (j.trigger_event IN ('customer.birthday_approaching','customer.points_expiring','customer.created') AND COALESCE(j.reentry_cooldown_days,0) < 1) OR (j.auto_reentry_enabled = true AND COALESCE(j.reentry_cooldown_days,0) < 1)) ORDER BY j.status, co.company_name` · 켜진 실제 고객사 여정이 있으면 배포 전에 목록을 Harold 께 보고(배포 뒤 그 여정은 끝난 뒤 최솟값 동안 다시 넣지 않는다 = 덜 보내는 쪽)
- 확인: 행 = 미달 여정(1110 20시 다른 조건 실측 = 시연 회사 휴면 1건)
- 결과: 1110 Harold 서버 출력 = 6행 — 시연 회사 「휴면 고객 다시 만나기」(켜짐 · 휴면 · 0일) · 시연 회사 「신규 가입 환영」(멈춤 · 가입 · 0일) · 인비토 「고른 고객에게」 넷(초안 2 · 멈춤 2 · 0일) · 자동으로 다시 받기 켠 여정 0 · 실제 고객사 0. → 이 출력으로 설계 정정: 고른 고객에게 최솟값 1 → 0(템플릿 기본이 재진입 켬 · 0일이라 그 넷의 켜기가 거절됐을 것 · 원래 한 번만 들어오는 시작 사건) → 인비토 넷 = 영향 0. 남는 둘(시연 회사) = 휴면 여정은 배포 뒤 끝난 뒤 7일 동안 다시 넣지 않음 · 신규 가입 여정은 다시 켤 때 「최소 1일」 안내 → 통과

### C123-H1 · 한줄로 배포(여정 재진입 대기 최솟값 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C123
- 단계: 한줄로 배포
- 선행: C123-P1(결과 있음) · Codex 설계 2R · 구현 3R approve · 커밋(Harold · 다른 세션 파일 뺌) → push
- 기대: 설계서 docs/2026-11-10-journey-reentry-floor-design.md · 재진입 허용 여정 = 끝난 뒤 계약 최솟값(휴면 7일 · 생일 · 포인트 · 가입 1일 · 사건형 · 고른 고객에게 0) 동안 다시 넣지 않음 · 자동으로 다시 받기 = 재진입 켠 여정만 · 끝난 뒤 최소 1일 · 미가입 직접발송 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → pm2 reload · 기동 에러 0 · dist grep reentryHoldSql ≥ 1 · 프론트 dist grep 「1시간마다 다시 넣어요」 ≥ 1
- 결과: 1110 22:46 백엔드 build:safe 가 한 파일이 깨진 판을 끼움 → 22:47:34 재시작부터 errored(10시간 정지 · C124 카드) → 1111 08:38:07 다시 빌드해 online · 1111 13:55:40 C125-H1 판(백엔드 + 프론트 둘 다 다시 빌드)에 C123 코드 포함 · **미확인 = dist grep 둘(reentryHoldSql · 프론트 문구) · 1110 밤 프론트 빌드 여부** — 서버 출력을 받지 못했다

### C123-S1 · 실측(배포 다음 날 · 휴면 여정 재진입 0)
- 카드: C123
- 단계: 사후
- 선행: C123-H1
- 기대: 서버 셸 한 줄 = `SELECT COUNT(*) AS again FROM journey_executions e JOIN journeys j ON j.id = e.journey_id JOIN companies co ON co.id = j.company_id WHERE j.trigger_event = 'customer.dormant' AND j.allow_reentry = true AND e.entered_at > '<배포 시각>' AND EXISTS (SELECT 1 FROM journey_executions p WHERE p.journey_id = e.journey_id AND p.customer_id = e.customer_id AND p.id <> e.id AND p.status <> 'active' AND COALESCE(p.completed_at, p.entered_at) > e.entered_at - INTERVAL '7 days' AND COALESCE(p.completed_at, p.entered_at) <= e.entered_at)` = 0(배포 뒤 들어온 휴면 여정 실행 가운데 같은 고객의 앞 실행이 끝난 지 7일 안인 것 0)
- 확인: again = 0
- 결과: (대기)

### C123-T1 · 직원 지시문(설계서 §7 일곱 줄 · 초안 여정 · 발송 0)
- 카드: C123
- 단계: 사후
- 선행: C123-H1
- 기대: 휴면 여정 = 「최소 7일」 · 0 을 넣어도 7 이상으로 저장 · 「1시간마다」 · 주문 완료 여정 = 0 저장 · 자동 켜면 최소 1일 · 재진입 끄면 자동도 꺼짐
- 결과: (대기)

### C124-P1 · 리허설(서버 pm2 실물 · 시험용 앱 · 운영 백엔드 무관)
- 카드: C124
- 단계: 배포 앞
- 선행: 커밋 → push → 서버 git pull(스크립트만 · 빌드 · 재시작 없음)
- 기대: administrator 셸 한 줄 = `bash /home/administrator/targetup-app/packages/backend/scripts/dist-gate-rehearsal.sh` · 1부 판 관문 다섯 갈래 + 판 잠금 둘(남이 쥠 · 풀림) · 2부 시험용 pm2 앱(wd-rehearsal)으로 online 기록 → 깨진 판 errored → 잠금 쥔 동안 건너뜀 → 돌던 판으로 되돌림 → 다시 손대지 않음
- 확인: 마지막 줄 「리허설 결과: 통과 14 · 실패 0」 · 「운영 백엔드 = 상태 · 재시작 횟수 · 기동 시각 그대로」(리허설 중 운영 백엔드가 따로 재시작되면 이 줄만 실패한다)
- 결과: 1111 09:57 Harold 서버 출력(HEAD ede69d59 · administrator 셸) = 통과 14 · 실패 0 — 판 관문 다섯 갈래 · 판 잠금 둘(flock 실물) · 시험용 앱 v1 online → 돌던 판 기록 → 깨진 v2 errored → 잠금 쥔 동안 건너뜀 → 「rollback 뒤 상태 = online」 → 다시 손대지 않음 · 운영 백엔드 online 44 · 기동 시각 그대로

### C124-H1 · 서버 설치(자동 복구 감시 crontab 한 줄 · 빌드 0 · 재시작 0 · DDL 0 · ENV 0)
- 카드: C124
- 단계: 한줄로 배포
- 선행: C124-P1
- 기대: administrator crontab 에 backend-watchdog 1분 줄 · 공용 경보 /usr/local/bin/ops-alert 실행 가능 · 운영 백엔드 무변화
- 확인: `which node pm2` 경로 = crontab PATH 안 · 1 ~ 2분 뒤 backend-watchdog.log 에 오류 줄 0 · 6분 뒤 ~/.hanjul-backend-watchdog.json 의 provenDistId 가 채워짐
- 결과: 1111 10:00 Harold 서버 출력 = crontab 한 줄(PATH=/usr/bin … node …backend-watchdog.js) · 상태 파일 ~/.hanjul-backend-watchdog.json 10:00 생성 · provenDistId 61011-1794353885866(지금 도는 판) · 기록 0줄 · 운영 백엔드 online · restarts 44 · uptime 30m · 경보 경로 ops-alert 는 같은 날 09:48 백업 중단 경보로 문자 · 메일 성공 확인

### C124-S1 · 실측(다음 백엔드 배포 때 · 관문 줄)
- 카드: C124
- 단계: 사후
- 선행: C124-H1
- 기대: build:safe 출력에 「두 번째 빌드(대조용)」 · 「[verify-dist] 통과 — .js N개 문법 · 두 판 M개 파일 일치」 · 빌드 시간 약 두 배
- 확인: 통과 줄이 있고 swap 줄이 그 뒤에 온다 · 실패면 옛 dist 유지(끼우지 않음)
- 결과: 1111 13:19:18 Harold 서버 출력(C125-H1 백엔드 build:safe) = 「tsc 빌드 시작 → dist-new」 → 「두 번째 빌드(대조용) → dist-new2」 → 「[verify-dist] 통과 — .js 868개 문법 · 두 판 3472개 파일 일치」 → 「빌드 성공 + atomic swap 완료」(app.js 61011 bytes) · 순서 = 통과 뒤 swap

### C125-H1 · 한줄로 배포(대행발송 늦은 보고 대기 해제 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C125
- 단계: 한줄로 배포
- 선행: Codex 구현 approve · 커밋(Harold · 다른 세션 파일 뺌) → push
- 기대: 설계서 docs/2026-11-11-agency-late-report-design.md · 늦은 보고가 닫힌 검사를 전부 통과로 바꾸면 그 검사로 장애가 남은 대행발송 건이 15분을 기다리지 않고 바로 다시 집힘 · 회복된 장애는 3번 셈에서 빠짐 · 검사 판정 · 청구 · 미가입 직접발송 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe(출력에 「[verify-dist] 통과」 = C124-S1 같이 확인) · 프론트 build:safe · 적재 0건 한 줄 → pm2 reload · status online · uptime 증가 · 기동 에러 0 · dist grep recoverAgencySpamErrors ≥ 1
- 결과: 1111 Harold 서버 출력 = git pull ede69d59..0c955aab(14 파일) · 백엔드 build:safe 13:19:18([verify-dist] 통과 · swap) · 프론트 build:safe 성공 · loading=0 → pm2 reload · pm2.log 13:55:40 exited(code 0 · SIGINT) → online · status online · uptime 2m · script path dist/app.js · unstable restarts 0 · dist grep recoverAgencySpamErrors = agency-send-worker.js 2 · spam-filter.js 1 · 에러 로그 13:20 ~ 13:59 = 합성 데이터 안내 한 줄(13:56:42)뿐 · 업무시간 배포(Harold 「지금 배포」)

### C125-S1 · 실측(배포 뒤 · 회복 사건이 생긴 접수의 대기 시간)
- 카드: C125
- 단계: 사후
- 선행: C125-H1
- 기대: 서버 셸 한 줄 = 설계서 §7 의 SELECT(장애 기록 시각 · 회복 시각 · 다음 단계 시각)
- 확인: 회복된 행 = recovered_at 뒤 1분 안에 next_at · 회복 안 된 행 = 옛 그대로 15분 뒤 · 회복 사건이 0행이면 통신사 지연이 없었던 것(닫힘 아님 · 다음 발생 때 다시)
- 결과: 1111 Harold 서버 출력 = 배포(13:55:40) 뒤 장애 사건 1행 · 접수 d1ef7238 · 장애 17:38:30 → 회복 17:38:48 → 다음 단계 17:38:51(회복 18초 · 회복 뒤 3초 = 15분 대기 없음 · 옛 실측 17분 50초) · 닫힘

### C126-P1 · 배포 전 실측(읽기만 · 바뀌는 대상 수)
- 카드: C126
- 단계: 사전
- 선행: 없음
- 기대: 서버 셸 한 줄씩 = 설계서 docs/2026-11-11-journey-recheck-design.md §8 의 P1 ① ② ③ SELECT
- 확인: ① 켜진 재진입 허용 + 저장 대기일 > 0 여정(다음 진입이 여정 길이만큼 늦어지는 여정) ② 켜진 여정에 남은 멈춘 실행 수(그 고객은 그 계보에 새로 들어오지 않게 된다) ③ 조건 태그가 든 여정 문자 칸 수(AI 고치기 대상에서 빠지는 칸) — 수를 기록(0 이어도 닫힘 · 배포를 막는 값 아님)
- 결과: 1111 18:0x Harold 서버 출력(배포 직후 실측) = 적재 중 발송 0 · ① 재진입 허용 + 저장 대기일 > 0 켜진 여정 = 1(c7c97996 사내 회사 · customer.dormant · 90일) · ② 켜진 여정의 멈춘 실행 = 0행 · ③ 조건 태그가 든 문자 칸 = 681fed7a 멈춘 여정 4 · c7c97996 초안 2 · 끝난 여정 1 · d284960d 초안 1(켜진 여정 0)

### C126-H1 · 한줄로 배포(1110 여정 처방 재점검 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C126
- 단계: 한줄로 배포
- 선행: Codex 구현 approve · 커밋(Harold · 다른 세션 파일 뺌) → push · C126-P1
- 기대: 설계서 docs/2026-11-11-journey-recheck-design.md · 멈춘 실행이 있는 고객은 그 계보에 새로 들어오지 않음 · 재진입 대기일 = 끝난 뒤 max(최솟값, 저장 대기일) · 자동 재진입 워커 = 잠금 안 값으로 판정 · 여정 AI 고치기 넷 = 새 템플릿 문법이 든 안은 버림 · 조건문이 든 문안은 AI 가 고치지 않음 · 미가입 직접발송 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe(출력에 「[verify-dist] 통과」) · 프론트 빌드 없음(화면 수정 0) · 적재 0건 한 줄 → pm2 reload · status online · uptime 증가 · 기동 에러 0 · dist grep openExecutionSql ≥ 1 · journeyRevisedCopy ≥ 1
- 결과: 1111 Harold 서버 출력 = HEAD 1a3fbdbf · 백엔드 build:safe 17:54:57([verify-dist] 통과 .js 869개 · 두 판 3476개 일치 · swap) · pm2 reload → created at 17:55:29 · online · uptime 34s → 82s · unstable restarts 0 · 재시작 횟수 47 · dist grep openExecutionSql 4 · journeyRevisedCopy 4 · 에러 로그 17:55:29 뒤 = 합성 데이터 안내 한 줄(17:56:31)뿐 · 프론트 빌드 없음(화면 수정 0) · 재시작 앞 적재 0건 확인 줄은 출력에 없음(P1 과 함께 지금 건수 확인) · P1 은 배포 직후 실측으로 받는다 · 18:1x 추가 확인 = 서버 메모리 62GB 중 여유 39GB · 백엔드 재시작 8분 239.4MB(힙 106MB · 상한 1700MB) · 재시작 뒤 에러 로그 0줄(안내 줄 제외) · 여정 스케줄러 넷 17:55:30 시작 · 자동 재진입 워커 한 회차 완료(대상 여정 0개) · 재시작 뒤 새 여정 실행 0행(진입 감시의 넣기는 아직 미관측 → S1 때 확인) · 메모리 상한 강제 재시작 누적 41 그대로(마지막 11-10 18:03:49 · 오늘 0건)

### C126-S1 · 실측(배포 뒤 · 한 고객 한 계보에 미완료 실행 둘)
- 카드: C126
- 단계: 사후
- 선행: C126-H1(하루 뒤 = 진입 감시 · 자동 재진입이 돈 뒤)
- 기대: 서버 셸 한 줄 = 설계서 §8 의 S1 SELECT(배포 시각을 넣는다)
- 확인: 상태형 뽑기로 들어오는 시작(휴면 · 생일 · 포인트 · 주기 이탈 · 등급 · 장바구니 · 조회)과 「고른 고객에게」 행 = 0 · 사건 커서로 들어오는 시작은 판정 대상 아님
- 결과: 1114 Harold 서버 출력(C133-H1 재시작 전 · 배포 시각 2026-11-11 17:55:29+09 넣음) = cdp.purchase 28 한 줄뿐(구매 사건 커서 시작 = `journey-cdp-cursor.ts resolveCdpCursorEventName` · 판정 대상 아님) · 상태형 뽑기 시작 · custom 행 0 = 기대대로

### C126-T1 · 직원 시트(여정 AI 고치기 넷의 변수 표기)
- 카드: C126
- 단계: 직원 시트
- 선행: C126-H1
- 기대: 설계서 §7 직원 지시문 1 ~ 6(테스트계정 · 초안 여정 · 발송 0)
- 확인: 다듬기 · A/B · AI 수정 결과에 `{{` · `{%` 0 · 이름 자리 = %고객명% · 조건문이 든 칸의 AI 다듬기 = 안내 문구 · 본문 그대로
- 결과: (대기 · 로드맵 묶음이 끝난 뒤 한 번)

### C127-H1 · 한줄로 긴급 배포(알림톡 직접발송 「실패 시 문자」 창 저장 · 프론트만 · DDL 0 · ENV 0)
- 카드: C127
- 단계: 한줄로 배포
- 선행: Codex approve(1R) · 커밋(Harold · 세 파일만 = AlimtalkSendModal.tsx · AlimtalkChannelPanel.tsx · alimtalk-fallback-save-1111.test.ts) → push
- 기대: 「실패 시 문자」 창에서 고른 종류 · 대체문안 · 제목이 [저장] 한 번에 들어간다(옛: 「원문 그대로」 고정 → LMS 제목 요구로 발송 막힘) · 백엔드 코드 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → pm2 reload · status online · uptime 증가 · 접수자(박성용) 화면 확인 = 대체 안함 저장 → 칸에 「대체 안함」 · 대체문안 작성 저장 → 칸에 「대체문안 작성」 · 다시 열면 넣은 제목 · 문구 그대로
- 결과: 1111 Harold 서버 출력(확인 한 줄) = HEAD d8b5367d(origin/main 같음) · backend dist/app.js 16:40 · frontend dist/index.html 16:42(커밋 뒤 두 빌드가 끼워짐) · pm2 targetup-backend online · 재시작 횟수 46 · 메모리 619.7MB · pm2 describe = created at 16:42:27(백엔드 빌드 16:40 뒤 재시작) · uptime 68m · unstable restarts 0 · script path dist/app.js · 남은 = 접수자 화면 확인

### C128-H1 · 한줄로 배포(직접발송 치환 = 올린 이름 우선 · 백엔드만 · DDL 0 · ENV 0 · C126-H1 과 한 배포)
- 카드: C128
- 단계: 한줄로 배포
- 선행: Codex approve(1R) · 커밋(Harold · C126 과 한 커밋) → push · C126-P1
- 기대: 직접발송(문자 · 브랜드 · 알림톡의 %이름% · %고객명% · %성함%)에서 올린 이름이 있으면 그 이름이 나간다 · 올린 이름이 빈 값이면 옛 그대로 고객 DB 이름 · 고객 DB 에 그 번호가 없는 회사는 변화 0
- 확인: C126-H1 과 같은 빌드 · 재시작 · 접수자 확인(C128-T1)으로 닫는다
- 결과: 1111 C126-H1 과 같은 배포(HEAD 1a3fbdbf · 17:55:29 재시작) · dist messageUtils.js 의 옛 조건 이름 customerNameEmpty = 0(새 규칙 판) · 남은 = 접수자 확인(C128-T1)

### C129-DDL-1 · journeys 날짜형 시작의 훑은 날(생일 임박 · 연 단위 포인트 소멸 따라잡기 · 설계서 docs/2026-11-11-journey-remaining-nine-design.md §10 처방 32) · ★ 배포 앞
- 카드: C129
- 단계: DDL
- 선행: 없음(배포 앞)
- 의미 바꿈: 아니오(칸 추가 · 옛 코드는 읽지 않는다 · 값 NULL = 따라잡지 않는다 = 종전 · 새 코드는 칸이 없으면 종전 동작)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'journeys' AND column_name = 'last_state_cursor_on';
- 확인: 한 줄 · date · YES
- 결과: 1112 00:1x Harold 서버 출력 = 실행 전 확인 0행 → SET · ALTER TABLE → 확인 한 줄 last_state_cursor_on · date · YES · 배포(재시작 00:08:47) 뒤에 넣음 = 그 사이 날짜형 따라잡기만 꺼진 종전 동작 · 코드의 칸 확인은 5분 주기(재시작 없음)

> C129-DDL-1 · 배포 앞 · 칸 추가 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C129-DDL-1
SET lock_timeout = '3s';
ALTER TABLE journeys
  ADD COLUMN IF NOT EXISTS last_state_cursor_on date NULL;
```

### C129-P1 · 배포 전 실측(읽기만)
- 카드: C129
- 단계: 사전
- 선행: 없음
- 기대: 서버 셸 한 줄씩 = 설계서 docs/2026-11-11-journey-remaining-nine-design.md §8 의 P1 ① ② ③ SELECT + §10-7 의 ④ ⑤ SELECT
- 확인: ① 끝난 시각이 있는데 멈춤으로 남은 실행 수(0 이 아니면 그 행을 completed 로 되돌리는 한 줄을 그때 낸다) ② 켜진 여정의 멈춘 실행 수 ③ 재진입 허용 여정의 시작 사건별 저장 대기일(최솟값 아래 줄 = 붙이기 · 떼기 흔적) ④ 선불 회사의 켜진 여정 알림톡 칸(0 이 아니면 = 배포 뒤 차감 단가가 max(알림톡, 고른 대체)로 오르는 대상 · 그 칸의 대체 유형과 회사 SMS · LMS 단가 설정을 함께 본다 · 고른 대체 단가가 비어 있으면 배포 뒤 그 칸에서 여정이 멈춘다) ⑤ 켜짐 · 멈춤 상태의 날짜형 시작(생일 임박 · 연 단위 소멸) 여정 수(멈춘 것 = 배포 뒤 처음 켤 때는 기록이 없어 따라잡지 않는다)
- 결과: 1112 00:1x Harold 서버 출력(배포 직후 실측) = ① 0행 · ② 0행 · ③ 19행 가운데 저장 대기일이 계약 최솟값 아래 = 3(customer.dormant 0일 켜짐 1 · customer.created 0일 멈춤 1 · customer.cycle_lapsed 0일 초안 1 · 읽을 때 max(최솟값, 저장값)이라 값 고침 없음) · ④ 0행(선불 회사의 켜진 여정에 알림톡 칸 없음 = 지금 차감 단가가 바뀌거나 단가 미설정으로 멈추는 여정 없음) · ⑤ 멈춘 생일 임박 2 · 켜진 날짜형 0 · 1112 Harold = 여정을 쓰는 고객사는 아직 없음(직원 시험만)

### C129-H1 · 한줄로 배포(여정 남은 결함 아홉 건 + 결정 둘 D10 · D11 · 백엔드만 · DDL 1 = C129-DDL-1 배포 앞 · ENV 0)
- 카드: C129
- 단계: 한줄로 배포
- 선행: Codex 구현 approve · 커밋(Harold · 다른 세션 파일 뺌) → push · C129-P1 · C129-DDL-1(배포 앞 · 없이 올라가도 날짜형 따라잡기만 꺼진 종전 동작)
- 기대: 설계서 §4 처방 1 ~ 25 + §10 처방 26 ~ 37 · 화면 수정 0 · 정산기 · 환불 함수 · 직접발송 수정 0 · 선불 차감 함수 = 여정 알림톡 칸의 원장 열쇠(kakaoCharge)만 추가(다른 호출 = 옵션 없음 = 종전)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 적재 0건 한 줄 → pm2 reload · status online · uptime 증가 · 기동 에러 0 · dist grep CLEAR_UNPAID_CLAIMS_SQL ≥ 1 · reentryFloorSetSql ≥ 1 · resolveKakaoCharge ≥ 1 · OPEN_STATE_SCAN_SQL ≥ 1
- 결과: 1112 Harold 서버 출력 = Harold 직접 실행(git pull · 백엔드 build:safe · 프론트 build:safe · pm2 reload) · HEAD ddbea40c3fd1 · dist/.installed 00:07:33(판 검증을 통과해 끼운 뒤에만 찍히는 표식) · created at 00:08:47 · online · uptime 26s → 88s · 재시작 횟수 48 그대로 · unstable restarts 0 · script path dist/app.js · dist grep CLEAR_UNPAID_CLAIMS_SQL 1 · reentryFloorSetSql 1 · resolveKakaoCharge 3 · OPEN_STATE_SCAN_SQL 1 · 에러 로그 00:08:47 뒤 = 합성 데이터 안내 한 줄(00:09:48)뿐 · build:safe 출력([verify-dist] 통과 줄)과 재시작 앞 적재 0건 확인 줄은 받은 출력에 없음 · DDL 은 재시작 뒤(C129-DDL-1) · P1 은 배포 직후 실측 · 재시작 뒤 적재 중 캠페인(preparing · queued · processing) = 0

### C129-S1 · 실측(배포 뒤)
- 카드: C129
- 단계: 사후
- 선행: C129-H1(하루 뒤)
- 기대: 설계서 §8 P1 ① ② 를 다시 실행 + 켜진 날짜형 시작 여정의 last_state_cursor_on(SELECT id, trigger_event, last_state_cursor_on FROM journeys WHERE status = 'active' AND trigger_event IN ('customer.birthday_approaching', 'customer.points_expiring'))
- 확인: ① 0 유지 · ② 켜진 여정의 멈춘 실행 0 유지 · 여정 쪽 오류 로그 0 · 날짜형 여정의 기록 = KST 오늘 또는 어제(회차가 열려 있는 동안은 어제) · 선불 여정 알림톡 차감 행이 생겼으면 설명에 「결과별 정산」 꼬리
- 결과: (닫히지 않음) 1114 Harold 서버 출력(C133-H1 재시작 전) = ① 0행 · ② 0행 유지 · 켜진 날짜형 시작 여정 0행(last_state_cursor_on 판정 표본 없음 = 미검증) · 여정 쪽 오류 로그 0 아님 = 「[JourneyExecutor] 적재 중 표식 정리 실패 campaign=998900e1-00af-4f17-bc58-003ff4bf07c6: 완료된 캠페인의 target_count는 변경할 수 없습니다 (old=9, new=10)」 5분마다(1114 치 에러 로그 journey 줄 107 · 1112 · 1113 치 파일 0 · 1111 치 13) → B-1114-1(원인 · 영향 미진단) · 선불 여정 알림톡 차감 행 = 이번에 재지 않음

### C129-T1 · 직원 시트(붙이기 · 떼기 대기 일수 · AI 수정의 알림톡 칸)
- 카드: C129
- 단계: 직원 시트
- 선행: C129-H1
- 기대: 설계서 §7 직원 지시문 1 ~ 5(테스트계정 · 초안 여정 · 발송 0)
- 확인: 뗀 뒤 대기 일수 7 이상 · AI 수정 뒤 알림톡 칸의 템플릿 · 변수 · 실패 시 문자 그대로 · 알림톡 칸 추가 요청 = 안내 문구
- 결과: (대기 · 로드맵 묶음이 끝난 뒤 한 번)

### C128-T1 · 접수자 확인(이새에프엔씨 · 박성용)
- 카드: C128
- 단계: 직원 시트
- 선행: C128-H1
- 기대: 고객 DB 에 다른 이름으로 들어 있는 번호를 엑셀에 다른 이름으로 올려 %이름% 문안으로 직접발송(자기 번호 한두 건)
- 확인: 받은 문자의 이름 = 엑셀의 이름(화면 미리보기와 같다) · 엑셀 이름 칸을 비운 줄 = 고객 DB 이름
- 결과: 1111 저녁 Harold 전달 = 「직접발송 적용 잘 되었댄다」(접수자 확인) · 닫힘

### C130-DDL-1 · 대행 메일 접수 원장에 반려 회신 제목 · 본문 칸(설계서 docs/2026-11-13-c130-agency-optout-notice-reply-body-design.md §3 · §4②) · ★ 배포 앞
- 카드: C130
- 단계: DDL
- 선행: 없음(배포 앞 · .62 → .57 전환을 마친 뒤)
- 의미 바꿈: 아니오(칸 추가 · NULL 허용 · 옛 코드는 읽지 않는다 · 새 코드는 칸이 없으면 종전 문장 · 관제는 「마이그레이션 필요」 안내)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, character_maximum_length, is_nullable FROM information_schema.columns WHERE table_name = 'agency_send_email_intake' AND column_name IN ('reply_subject', 'reply_text') ORDER BY column_name;
- 확인: 두 줄 · reply_subject · character varying · 200 · YES / reply_text · text · (빈칸) · YES
- 결과: 1113 07시대 Harold 서버 출력(.62 · administrator · hostname 확인 줄 통과) = SET · ALTER TABLE → 확인 두 줄 reply_subject · character varying · 200 · YES / reply_text · text · (빈칸) · YES · 코드 배포 앞에 실행(옛 코드는 칸을 읽지 않음)

> C130-DDL-1 · 배포 앞 · 칸 추가 둘 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C130-DDL-1
SET lock_timeout = '3s';
ALTER TABLE agency_send_email_intake
  ADD COLUMN IF NOT EXISTS reply_subject varchar(200) NULL,
  ADD COLUMN IF NOT EXISTS reply_text text NULL;
```

### C130-H1 · 한줄로 배포(대행발송 수신거부 줄 겹침 안내 + 메일 반려 회신 본문 보기 · 백엔드 + 프론트 · DDL 1 = C130-DDL-1 배포 앞 · ENV 0)
- 카드: C130
- 단계: 한줄로 배포
- 선행: Codex 구현 approve · 커밋(Harold · 다른 세션 파일 뺌) → push · .62 → .57 전환 끝 · C130-DDL-1
- 기대: 설계서 §4 처방 ① ② · 미가입 · 직접발송 변화 0 · 광고 꼬리 문장(buildAdMessage) 결과 변화 0 · 고객 문안 고침 0
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → pm2 reload · status online · 기동 에러 0 · dist grep agencyOptOutNotice ≥ 1 · readRecentRejectedIntakes ≥ 1 · sendRejectReply ≥ 1
- 결과: 1113 오전 Harold 「배포 완료했고」(커밋 f3623b12 · push · 서버 pull · build:safe · 재시작은 Harold 직접 · 서버 출력 = 이 세션에 미수신) → 1113 09:12 C132 판(5b7c709d · 이 코드 포함) 재시작 뒤 Harold 서버 출력 = dist grep utils/agency-send-intake.js 「function readRecentRejectedIntakes(」 1 · utils/agency-send-mail-worker.js 「function sendRejectReply(」 1 · online · uptime 2m · unstable 0 · 재시작 뒤 에러 0(agencyOptOutNotice 는 이번 grep 에 넣지 않음) · 닫힘

### C130-T1 · 직원 시트(수신거부 줄 안내 · 반려 회신 본문 보기)
- 카드: C130
- 단계: 직원 시트
- 선행: C130-H1
- 기대: 설계서 §6 직원 지시문(테스트계정 · 도달 불가 번호 · 발송 0)
- 확인: 「무료」 없는 수신거부 줄 문안 = 미리보기 · 접수 · 상세 · 직원 상세에 안내 상자 · 「무료수신거부」 문안 = 상자 없음 · 메일 반려 1건 = 슈퍼관리자 메일 접수 행을 누르면 업체가 받은 메일 제목 · 본문
- 결과: (대기 · 로드맵 묶음이 끝난 뒤 한 번)

### C131-DDL-1 · 비토 라인 큐 표 색인(MySQL .62 smsdb · SMSQ_SEND_16 · 13 · 14 · 15 · 설계서 docs/2026-11-13-c131-bito-line-scan-report-speed-design.md §4-1 · §7) · 배포와 무관
- 카드: C131
- 단계: 사전
- 선행: 없음
- 의미 바꿈: 아니오(색인 추가 · ALTER TABLE SMSQ_SEND_{16,13,14,15} ADD INDEX idx_status_seq_sendreq (status_code, seqno, sendreq_time), ALGORITHM=INPLACE, LOCK=NONE · lock_wait_timeout 60 · 표 하나씩 · PG 블록 아님)
- 기대: 설계서 §7 순서 · ⑤ 판정(에이전트 큐 조회 = 색인 · filesort 0)
- 확인: .57 = 전환 런북 §8-5 확인 SELECT 만
- 결과: 1113 08:29:07 ~ 08:32:50 Harold 실행 끝(C131 세션 보고) = 16 2초 · 13 12초 · 14 3분 6초 · 15 21초 · 실패 0 · 14번 잠금을 막던 읽기 조회만 KILL QUERY 4 · ⑤ 합격(에이전트 조회 Covering index lookup idx_status_seq_sendreq · filesort 0 · 0.02 ~ 0.6ms)

### C131-H1 · 한줄로 백엔드(R94 큐 표 전체 훑기 지킴이 · c5b199d7 · ENV 0 · DDL 0 · 프론트 변화 0)
- 카드: C131
- 단계: 한줄로 배포
- 선행: C131 Codex 구현 approve · 커밋 · push
- 기대: MySQL 실행 다섯 자리가 noteQueueSql 을 부른다 · 위반 = 로그 한 줄 + 경보(막지 않음)
- 확인: dist grep noteQueueSql 호출 config/database.js 4 · utils/queue-load-tx.js 2 · utils/sms-queue.js 1 · dist/utils/queue-scan-guard.js 있음 · 재시작 뒤 [queue-scan-guard] 줄 0
- 결과: 1113 09:12 C132 판(5b7c709d)과 한 재시작 · Harold 서버 출력 = dist 「noteQueueSql)(」 config/database.js 4 · utils/queue-load-tx.js 2 · utils/sms-queue.js 1 · utils/queue-scan-guard.js 「function noteQueueSql(」 1 · 에러 로그(console.warn 이 찍히는 곳) 「queue-scan-guard」 0줄(이 코드가 처음 든 판이라 파일 전체 = 재시작 뒤) · 경보 대기 표(system_alert_pending)는 보낸 뒤 지워지므로 로그 줄로 판정

### C131-H2 · 비토 에이전트 새 판(bito-gateway 미커밋 reportQueue · grpc_client.go · report_queue_test.go)
- 카드: C131
- 단계: 출고
- 선행: .62 → .57 전환 뒤 · 출고 절차 확정(DEPLOY-RUNBOOK 에 에이전트 절 없음 · AGENT_MANUAL §16)
- 기대: 한 대씩 새 판 → 그 대 기동 · Poller 확인 → 그 대만 report_concurrency 1 → 8 → 다음 대(옛 판에서 report_concurrency 만 올리면 같은 행 결과 순서가 깨짐)
- 확인: 대마다 기동 · 결과 반영 순서
- 결과: (대기 · 1113 합친 배포에서 뺌 · C131 세션 권고 · DDL 뒤 측정에서 에이전트 병목 아님) · ★1119 병목 = 에이전트 결과 일꾼 1개 확정 → 1120 = Agent 1.0.35(bito-gateway `d5b210f`) 네 대 원격 배포 끝 · 네 대 모두 `report_concurrency: 4`(hanjul-04 시험 8건 결과 7 반영 · 실패 0 · 1건 폰 꺼짐 대기 → 나머지 셋 Harold 「전부 다 켜」) · 고객 배포자료 게시 08:12 끝 · 1120 10:00 18만 건 대조 = 칸마다 0 차이 · 반영 1분 약 9,500 · 일꾼 8 = 보류(Harold · 설계서 §8-3 일꾼늘리기)

### C131-S1 · 실측(백엔드 배포 뒤 하루)
- 카드: C131
- 단계: 사후
- 선행: C131-H1(하루 뒤)
- 기대: [queue-scan-guard] 로그 0 · 경보 원장 pass='queue-scan-guard' 0 · 첫 대량 발송 날 슬로 로그에 에이전트 큐 조회 · 감시 · 정리 워커 줄 0(설계서 §8)
- 확인: 위 셋
- 결과: (대기)

### C131-T1 · 직원 시트
- 카드: C131
- 단계: 직원 시트
- 선행: C131-H1
- 기대: 없음(화면 변화 0 · 설계서 §9)
- 확인: 닫힘 = Harold 실측(C131-S1)
- 결과: 직원 시트 없음(설계서 §9)

### C132-DDL-1 · 발송ID 브랜드 비친구 단가 칸(설계서 docs/2026-11-13-c132-four-tickets-design.md §4 · 접수 cmwbrqgnd19eojnscjynhf3fo) · ★ 배포 앞
- 카드: C132
- 단계: DDL
- 선행: 없음(배포 앞 · 새 코드의 청구 SELECT 가 이 칸을 읽는다)
- 의미 바꿈: 아니오(칸 추가 · NULL = 비친구도 친구 단가 = 종전 금액)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'company_agent_ids' AND column_name = 'cost_per_brand_nonfriend';
- 확인: 한 줄 · numeric · YES
- 결과: 1113 Harold 서버 출력(.62 · administrator · hostname 확인 줄 통과) = SET · ALTER TABLE → 확인 한 줄 company_agent_ids · cost_per_brand_nonfriend · numeric · YES · 코드 배포 앞

> C132-DDL-1 · 배포 앞 · 칸 추가 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C132-DDL-1
SET lock_timeout = '3s';
ALTER TABLE company_agent_ids
  ADD COLUMN IF NOT EXISTS cost_per_brand_nonfriend numeric NULL;
```

### C132-DDL-2 · 대행 접수 광고 표기 정책 칸(이메일 접수 = 문안 그대로 · 설계서 §2 · 서 팀장 요청) · ★ 배포 앞
- 카드: C132
- 단계: DDL
- 선행: 없음(배포 앞 · 칸이 없으면 새 코드도 종전 표기 = 이메일 접수 표기 제거가 꺼진 채로 돈다)
- 의미 바꿈: 아니오(칸 추가 · NULL = 종전 표기 · 배포 전 접수는 승인 · 미리보기 · 발송 모두 종전)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'agency_send_requests' AND column_name = 'ad_text';
- 확인: 한 줄 · boolean · YES
- 결과: 1113 Harold 서버 출력(같은 명령) = SET · ALTER TABLE → 확인 한 줄 agency_send_requests · ad_text · boolean · YES · 코드 배포 앞(옛 코드는 칸을 읽지 않음 · 배포 전 접수 = NULL = 종전 표기)

> C132-DDL-2 · 배포 앞 · 칸 추가 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C132-DDL-2
SET lock_timeout = '3s';
ALTER TABLE agency_send_requests
  ADD COLUMN IF NOT EXISTS ad_text boolean NULL;
```

### C132-H1 · 한줄로 배포(이메일 대행 문안 그대로 · 발신번호 사용 범위 · 발송ID 브랜드 비친구 단가 · 백엔드 + 프론트 · DDL 2 배포 앞 · ENV 0)
- 카드: C132
- 단계: 한줄로 배포
- 선행: Codex 구현 approve · 커밋(Harold · 다른 세션 파일 뺌) → push · C132-DDL-1 · C132-DDL-2
- 기대: 설계서 §2 ~ §4 · 미가입 · 직접발송 변화 0 · 배포 전 접수 표기 그대로 · 배포 뒤 이메일 접수 = (광고) · 무료수신거부 없음
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · uptime · dist grep agencyAdTextValue ≥ 1 · CALLBACK_USAGE_SCOPE_SQL ≥ 1 · adTextOn ≥ 1
- 결과: 1113 Harold 서버 출력 = git pull f3623b12..5b7c709d · 백엔드 build:safe 「[verify-dist] 통과 — .js 871개 문법 · 두 판 3484개 파일 일치」 · 프론트 build:safe 성공 · loading=0 → pm2 restart targetup-backend --update-env · online · uptime 2m · restarts 50 · unstable 0 · 재시작 뒤 에러 = 합성 데이터 안내 한 줄뿐 · dist grep(각 「function 이름(」 줄 수) agency-send-intake.js agencyAdTextValue 1 · agency-send-optout.js agencyAdTextApplies 1 · direct-send-spec.js adTextOn 1 · callback-filter.js describeCallbackUsage 1(CALLBACK_USAGE_SCOPE_SQL 은 Codex 구현 1R 에서 describeCallbackUsage 로 바뀌어 이 이름으로 봄) · 화면 확인 = C132-T1

### C132-H2 · 비토 게이트웨이 배포(PAY 통계 성공 판정 = 콘솔과 같은 식 · 브랜드 G · GN · C131 과 한 번에)
- 카드: C132
- 단계: 게이트웨이 배포
- 선행: C132-H1(한줄로가 GN 을 먼저 안다) · 비토 Codex approve · 비토 런북 scripts/gw
- 기대: 적재기 카운터 = 결과 코드 판정(콜비서 V0011 Agent 경로 실패가 실패로) · 브랜드 묶음 = G · GN 한 문장
- 확인: 배포 뒤 GW_PAY_STATS_LOOKBACK_DAYS 를 2026-11-01 까지 덮는 값으로 한 번 → 게이트웨이 로그 「PAY 통계 적재 완료」 full=true · since=2026-11-01 · failed=0 한 줄 → 원래 값(실측 = 10 · 0916 drop-in · 처음에 3 이라 적은 것 정정) · 한줄로 에이전트 통계 콜비서 11월 = 비토 콘솔과 같은 성공 · 실패
- 결과: 1113 비토 커밋 8438331(Harold · 네 파일 경로 지정 · C131 미커밋 파일 뺌) · build.sh gateway = GW_BUILD_OK out/bito-gateway-8438331(C131 파일 여덟 개 stash 로 치우고 빌드 · BUILD_RC=0 · 되돌림 확인) · sha256 3278bf79…55fe · deploy.sh 62195b30…ff96(0929 판 그대로) · .65 현재 값 실측 = zz-paystats-lookback-0916.conf 10 · 프로세스 10 → zz-paystats-lookback-1113.conf(12) · daemon-reload(PID 2417457 그대로) → GW_DEPLOY_OK gateway 09:27:10(재기동 전 SENDING 0 · 백업 deploy-backups/20261113-092710-gateway.4f9m6B · DEPLOY_RC=0) · 새 PID 3079110 ERROR 0 · 09:27:25 「PAY 통계 적재 시작」 lookbackDays 12 · 09:27:41 「PAY 통계 적재 완료」 rows 51 · failed 0 · full true · since 2026-11-01 · 대조(V0011 · 닫힌 날짜) .65 콘솔 판정식(result-code.js 가 만드는 SQL 그대로) = pay-ingest-db RSRM_SalesStts 날짜마다 같음 = 11-06 6 · 1 · 5 · 0 / 11-10 3 · 2 · 1 · 0(L 2 · S 1) / 11-11 16,461 · 16,186 · 275 · 0 / 11-12 16,466 · 16,187 · 192 · 87(전체 · 성공 · 실패 · 대기) · upd 09:27:41 · 브랜드 = 11월 비토 고객(V) 유형 K · KL · L · S 뿐 = G · GN 발송 0 → ③ 비토 적재 실측은 첫 브랜드 발송 때 · 정리 = 1113 drop-in 삭제 · daemon-reload → 다음 기동 값 10 · PID 3079110 그대로 · /tmp 업로드 0 · 비토 push b858a23..8438331(Harold)

### C132-T1 · 직원 시트(이메일 대행 문안 그대로 · 사용 범위 칸 · 브랜드 두 칸 · 콜비서 통계)
- 카드: C132
- 단계: 직원 시트
- 선행: C132-H1 · C132-H2
- 기대: 설계서 §7 직원 지시문 1 ~ 5(테스트계정 · 도달 불가 번호 · 발송 0)
- 확인: 이메일 요청서 테스트 문자 · 상세 = (광고) · 무료수신거부 없음 · 화면 원스텝 = 종전 · 사용 범위 칸 · 브랜드 두 칸 · 콜비서 11월 통계 = 콘솔
- 결과: (대기 · 로드맵 묶음이 끝난 뒤 한 번)

### C133-DDL-1 · 소개 창 노출 기억 표(설계서 docs/2026-11-13-hanjul-v3-design.md §2 · §10 V3-DDL-1) · ★ 배포 앞
- 카드: C133
- 단계: DDL
- 선행: 없음(배포 앞 · 새 표 · 표가 없으면 새 코드는 503 DB_MIGRATION_PENDING = 소개 창을 띄우지 않는다)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'user_intro_acks' ORDER BY ordinal_position;
- 확인: 다섯 줄 · user_id uuid NO · intro_key character varying NO · login_marks ARRAY NO · dismissed_at timestamp with time zone YES · updated_at timestamp with time zone NO
- 결과: 1114 Harold 서버 출력(push 전 · 전환 전 .62) = CREATE TABLE · 확인 다섯 줄이 기대값과 같음

> C133-DDL-1 · 배포 앞 · 새 표 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C133-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS user_intro_acks (
  user_id uuid NOT NULL,
  intro_key varchar(40) NOT NULL,
  login_marks text[] NOT NULL DEFAULT '{}',
  dismissed_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, intro_key)
);
```

### C133-DDL-2 · 상품 신호 표(설계서 docs/2026-11-13-hanjul-v3-design.md §5-1 · §10 V3-DDL-2 · 매출 칸은 읽는 곳이 없어 뺐다) · ★ 배포 앞
- 카드: C133
- 단계: DDL
- 선행: 없음(배포 앞 · 새 표 · 표가 없으면 야간 워커는 로그 한 줄 · 화면 길은 503 DB_MIGRATION_PENDING)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'product_signal_daily' ORDER BY ordinal_position;
- 확인: 아홉 줄 · company_id uuid NO · door character varying NO · product_key character varying NO · day date NO · product_name character varying YES · views integer NO · carts integer NO · orders integer NO · updated_at timestamp with time zone NO
- 결과: 1114 Harold 서버 출력(push 전 · 전환 전 .62) = CREATE TABLE · CREATE INDEX · 확인 아홉 줄이 기대값과 같음

> C133-DDL-2 · 배포 앞 · 새 표 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C133-DDL-2
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS product_signal_daily (
  company_id uuid NOT NULL,
  door varchar(8) NOT NULL,
  product_key varchar(200) NOT NULL,
  day date NOT NULL,
  product_name varchar(200) NULL,
  views int NOT NULL DEFAULT 0,
  carts int NOT NULL DEFAULT 0,
  orders int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, door, product_key, day)
);
CREATE INDEX IF NOT EXISTS idx_product_signal_company_day ON product_signal_daily (company_id, day);
```

### C133-DDL-4 · 업종 평균 스냅숏 표(설계서 docs/2026-11-13-hanjul-v3-design.md §4-1 · §10 V3-DDL-4) · ★ 배포 앞
- 카드: C133
- 단계: DDL
- 선행: 없음(배포 앞 · 새 표 · 표가 없으면 야간 워커는 로그 한 줄 · 화면 길은 503 DB_MIGRATION_PENDING = 비교 줄 없음)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'benchmark_company_daily' ORDER BY ordinal_position;
- 확인: 다섯 줄 · day date NO · company_id uuid NO · industry_code character varying NO · metric character varying NO · value double precision NO
- 결과: 1114 Harold 서버 출력(push 전 · 전환 전 .62) = CREATE TABLE · CREATE INDEX · 확인 다섯 줄이 기대값과 같음

> C133-DDL-4 · 배포 앞 · 새 표 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C133-DDL-4
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS benchmark_company_daily (
  day date NOT NULL,
  company_id uuid NOT NULL,
  industry_code varchar(40) NOT NULL,
  metric varchar(40) NOT NULL,
  value double precision NOT NULL,
  PRIMARY KEY (day, company_id, metric)
);
CREATE INDEX IF NOT EXISTS idx_benchmark_day_industry_metric ON benchmark_company_daily (day, industry_code, metric);
```

### C134-DDL-1 · 여정 자동 판정 기록 표(설계서 docs/2026-11-14-journey-step-campaign-owner-design.md §5 S1) · 배포 앞뒤 무관
- 카드: C134
- 단계: DDL
- 선행: 없음(새 표 · 표가 없으면 판정은 하되 기록을 안 남기고 로그에 「기록 표 없음(C134-DDL-1)」 · 발송 · 화면 길과 무관)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'journey_selfcheck_daily' ORDER BY ordinal_position;
- 확인: 열한 줄 · company_id uuid NO · day date NO · failed_executions · errored_executions · stuck_claims · fault_logs · unclosed_campaigns · count_mismatch · violations integer NO · first_judged_at · last_judged_at timestamp with time zone NO
- 결과: 1116 Harold 실행(새 장비 .62 · DDL-2 와 한 줄 · push 앞) = SET · CREATE TABLE · information_schema 열한 줄 기대와 같음

> C134-DDL-1 · 새 표 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C134-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS journey_selfcheck_daily (
  company_id uuid NOT NULL,
  day date NOT NULL,
  failed_executions integer NOT NULL DEFAULT 0,
  errored_executions integer NOT NULL DEFAULT 0,
  stuck_claims integer NOT NULL DEFAULT 0,
  fault_logs integer NOT NULL DEFAULT 0,
  unclosed_campaigns integer NOT NULL DEFAULT 0,
  count_mismatch integer NOT NULL DEFAULT 0,
  violations integer NOT NULL DEFAULT 0,
  first_judged_at timestamptz NOT NULL DEFAULT NOW(),
  last_judged_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, day)
);
```

### C134-DDL-2 · 여정 세트 원장 표(설계서 docs/2026-11-14-journey-step-campaign-owner-design.md §12-2 S3) · 배포 앞뒤 무관
- 카드: C134
- 단계: DDL
- 선행: 없음(새 표 · 표가 없으면 여정 세트 워커만 쉬고 로그에 「원장 표 없음(C134-DDL-2)」 · 스위치 ENV 가 비어 있으면 이 표를 읽지도 않는다 · 발송 · 화면 길과 무관)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'journey_selfcheck_set' ORDER BY ordinal_position;
- 확인: 아홉 줄 · company_id uuid NO · set_key text NO · journey_id uuid YES · def_rev integer NO · validations integer NO · next_validate_at timestamp with time zone YES · last_reason text YES · created_at · updated_at timestamp with time zone NO
- 결과: 1116 Harold 실행(새 장비 .62 · DDL-1 과 한 줄 · push 앞) = CREATE TABLE · information_schema 아홉 줄 기대와 같음

> C134-DDL-2 · 새 표 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C134-DDL-2
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS journey_selfcheck_set (
  company_id uuid NOT NULL,
  set_key text NOT NULL,
  journey_id uuid,
  def_rev integer NOT NULL,
  validations integer NOT NULL DEFAULT 0,
  next_validate_at timestamptz,
  last_reason text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, set_key)
);
```

### C134-H1 · 한줄로 배포(B-1114-1 여정 단계 캠페인은 여정만 닫는다 + S3 여정 세트 워커 · 백엔드 + 프론트 한 줄 · DDL 2 = C134-DDL-1 · C134-DDL-2 · ENV 0 = 여정 세트 스위치는 비운 채)
- 카드: C134
- 단계: 한줄로 배포
- 선행: Codex 설계 1R 반영 · 구현 3R approve(1115) · S3(여정 세트 · 설계서 §12) 설계 Codex 4R approve · 구현 Codex 4R approve(1115) · 실 PG 전체 82파일 756 통과 = 통과 스탬프 찍힘(1115 09:16 · 낮 · 1114 23:36 · 1115 00:03 밤 실행에서 실패하던 다른 세션 시험 3건도 통과) · 단위 전체 820파일 13,193 중 13,192 통과(남은 1 = 아래 커밋 조건) · **C133 C + D 커밋 뒤 routes/ai.ts 의 통과 표식 세 줄을 CT(pretestAndMark) 호출로 바꾼다**(그때까지 계약 시험 journey-selfcheck-set-1115.test.ts 한 건이 빨간불 = 커밋 조건) · 커밋(Harold · 경로 · 문안 = 설계서 §11 · root-ledger.test.ts · journey-builder.ts 가 C133 C + D 와 한 파일 = 그 커밋 뒤) → push · C134-DDL-1 · C134-DDL-2 · **★1116 순서 바꿈 = C134 먼저 홀로**(1116 14:45 같은 결함 재발 · 운영 b3753555 · 합성 회사 · Harold 「꼼꼼히 수정해라」) = 겹치는 세 파일(routes/ai.ts · utils/journey-builder.ts · __tests__/root-ledger.test.ts)은 이 카드 절만 담은 패치 scratch/c134/partial.patch 를 index 에만(C133 C + D · C136 절은 작업 트리에 남음) · 커밋 판 사본(작업 트리 diff 를 거꾸로 적용해 HEAD 를 되살리고 blob 해시 대조 · 이 카드 파일만 얹음 · 다른 카드 새 파일 70 뺌)에서 backend tsc 0 · frontend tsc 0 · 단위 전체 820파일 통과 · 실 PG 전체 83파일 664 통과(1116 · 통과 기록 = 사본 판)
- 기대: 설계서 docs/2026-11-14-journey-step-campaign-owner-design.md §3 · 여정을 안 쓰는 회사 = 변화 0 · 여정 단계 캠페인은 그날 「보내는 중」으로 보이고 다음 날 여정이 닫는다 · 운영의 998900e1(완료 + 미확정 표식)은 표식 정리 주기가 다시 열어 확정한 뒤 닫는다 · 여정 세트 워커는 스위치 ENV 가 비어 있어 아무것도 안 한다(원장 표도 읽지 않는다)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep closeFinishedStepCampaigns ≥ 1 · applyListAutoComplete ≥ 1 · reopenStepCampaignForConfirm ≥ 1 · runJourneySelfcheck ≥ 1 · journeySetTick ≥ 1 · pretestAndMark ≥ 1 · 재시작 뒤 에러 로그에서 「적재 중 표식 정리 실패 campaign=998900e1」 이 멎음 · 로그에 「[journey-set]」 0줄(스위치 꺼짐) · SELECT status, result_final, target_count, sent_count FROM campaigns WHERE id = '998900e1-00af-4f17-bc58-003ff4bf07c6'; = 대상 수 · 발송 수 10 · 그 캠페인의 journey_step_logs 에 sending 0 · ★1116 재발 캠페인 b3753555-4ac9-4c92-8626-1a81bed5621c(배포 전 = completed · 대상 1 · 발송 1 · 실행 71c32db0 이 12번 오류 뒤 15:45 실패)도 같은 확인 = 대상 수 · 발송 수가 지금 값 + 그 캠페인의 sending 표식 수 · sending 0 · 두 캠페인을 다시 열 때 경보 「여정 단계 캠페인이 미확정 발송을 가진 채 완료로 닫혀 있어 다시 열었습니다」가 캠페인마다 한 번 = 기대(배포 전 목록이 닫은 흔적)
- 결과: 1116 17:05 ~ 17:07 Harold 실행(같은 pull 에 C138 beb01e0e 함께) = git pull 50b50da1..f01c711f fast-forward 48파일(package.json 0 = npm install 없음) · 백엔드 build:safe [verify-dist] 통과(.js 883 · 두 판 3532 파일 일치) · 빌드 성공 · 프론트 build:safe 빌드 성공(lazy 청크 55 · 비literal import 0) · `pm2 reload targetup-backend` ✓(적재 0건 한 줄 조건 없이 실행 · --update-env 없이 = 이번 범위의 새 env 는 비운 채 나가는 JOURNEY_SELFCHECK_SET_COMPANY_IDS 하나라 같은 결과 · 원장 계산의 AI_OPERATOR_ALLOWED_USERS 는 옛 이름(plan-guard.ts) · 원장 머리 a7426275 가 낡아 범위가 넓게 잡힌 것) · 배포 뒤 확인(1116 Harold 출력) = pm2 online · 서버 HEAD f01c711f · 적재 중 0 · dist grep 여섯 이름 ≥ 1 · b3753555 = 17:08:28 표식 정리 주기가 다시 열어 확정(대상 2 · 발송 2 · sending 0 · 다시 열기 경보 1번) · 그 뒤 「적재 중 표식 정리 실패」 0 · journey-selfcheck 첫 판정 위반 0 · 998900e1 = 대상 · 발송 9 · 그 캠페인 단계 기록 0 · 원인 = 그 여정이 지워져 칸 연결(journey_step_campaigns FK → journeys CASCADE) · 실행 · 단계 기록이 함께 지워짐(1116 C139 실측 = 칸 연결 없는 여정 캠페인 50 중 하나 · 단계 기록 0 · 살아 있는 칸 0 · 마지막 오류 10:47:37) · 기대한 10 은 지운 여정의 미확정 한 단위라 확정할 주인이 없다(큐에 10번째 줄이 있는지 = MySQL 미검증) · C138 dist 확인 = C138-H1 원장

### C134-S1 · 실측(배포 다음 날 아침)
- 카드: C134
- 단계: 사후
- 선행: C134-H1(다음 날 00:40 KST 뒤)
- 기대: 로그 「[journey-selfcheck] YYYY-MM-DD company=c7c97996 위반 0(…) · 연속 0 일수 n/7 · 7일 동안 안 나간 (시작 종류/채널) …」 · 「여정 단계 캠페인 N건 닫음」(campaign-sync-worker · 00:10 뒤 첫 주기)
- 확인: 위 두 줄 · 위반이 0 이 아니면 그 줄 그대로 · SELECT day, violations FROM journey_selfcheck_daily ORDER BY day DESC LIMIT 7;
- 결과: (대기)

### C134-ENV-1 · 합성 회사에 여정 세트 켜기(JOURNEY_SELFCHECK_SET_COMPANY_IDS = 인비토 회사 id 하나 · 설계서 §12)
- 카드: C134
- 단계: ENV
- 선행: C134-H1 · C134-DDL-2 · C134-S1(첫 판정 줄을 본 뒤)
- 의미 바꿈: 예(그 회사에만 워커가 시작 종류 11개의 여정을 만들고 · 발송 전 검증(스팸 검사 14건 · 회사 단가표 차감)을 거쳐 · 켠다(처음 켜기 크레딧 200 × 11 = 2,200 · 크레딧제 적용 회사일 때) · 켜진 여정은 합성 고객(도달 불가 번호)에게 문자를 낸다 = 통신사에서 전부 실패로 끝난다 · 손으로 켠 같은 시작 종류 여정이 있으면 같은 합성 고객이 두 통을 받는다 · 비우면 워커가 멈춘다(이미 켜진 세트 여정은 켜진 채 남는다 = 화면에서 멈추거나 끝낸다))
- 기대: ENV 에 인비토 회사 id(쉼표 없이 하나) · 비밀값 아님 · 합성 회사 허용 목록(SYNTHETIC_DATA_COMPANY_IDS)에 없는 id 는 무시된다 · 낮 09 ~ 18시에만 · 10분마다 여정 하나 = 처음 켜는 날 약 2시간
- 확인: restart --update-env 뒤 낮 시간 로그 「[journey-set] YYYY-MM-DD company=c7c97996 세트 11 · 켜짐 n · …」(하루 한 줄) · 「[journey-set] company=c7c97996 signup 켰다 …」 줄이 10분마다 · 못 켠 행은 사유 원문(크레딧 부족 · 보내는 번호 · 시작 종류 잠김 · 스팸 검사)이 같은 줄에 · SELECT set_key, journey_id IS NOT NULL AS made, def_rev, validations, next_validate_at, last_reason FROM journey_selfcheck_set ORDER BY set_key;
- 결과: (대기)

### C134-S2 · 실측(여정 세트 · ENV 다음 날 아침)
- 카드: C134
- 단계: 사후
- 선행: C134-ENV-1(다음 날 00:40 KST 뒤)
- 기대: 「[journey-set] … 세트 11 · 켜짐 11」 · 「[journey-selfcheck] … 위반 0 · 7일 동안 안 나간 (시작 종류/채널)」 줄이 줄어든다 · 세트 여정의 칸 알림은 꺼져 있어 담당자 휴대폰으로 결과 안내가 가지 않는다
- 확인: 위 두 줄 · SELECT j.name, j.status, j.pause_reason, COUNT(e.id) AS entered FROM journeys j LEFT JOIN journey_executions e ON e.journey_id = j.id WHERE j.id IN (SELECT journey_id FROM journey_selfcheck_set) GROUP BY 1, 2, 3 ORDER BY 1; = 켜짐 · 진입 수 · 멈춘 것이 있으면 사유 그대로(워커는 다시 켜지 않는다) · 하루 발송 수(설계서 §12-6 어림 200 ~ 400 = 미검증 → 이 값으로 대체)
- 결과: (대기)

### C135-DDL-1 · 이미지 스튜디오 무료체험 표(설계서 docs/2026-11-15-v3-popup-trial-design.md §5-4) · ★ 배포 앞
- 카드: C135
- 단계: DDL
- 선행: 없음(배포 앞 · 새 표 · 표가 없으면 체험 판정은 「없음」 = 미가입 회사는 종전 403 그대로 · 신청 · 상태 주소만 503 DB_MIGRATION_PENDING · 로그인 직후 창은 종전 소개 창)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'image_studio_trials' ORDER BY ordinal_position;
- 확인: 다섯 줄 · company_id uuid NO · requested_by uuid YES · requested_at timestamp with time zone NO · granted integer NO · used_keys ARRAY NO
- 결과: 1115 15:4x 실행(Harold · 운영 장비 58.227.193.62) · CREATE TABLE · 칸 다섯 줄 기대값과 같음 · 같은 조회에서 user_intro_acks 다섯 줄(user_id uuid NO · intro_key character varying NO · login_marks ARRAY NO · dismissed_at timestamp with time zone YES · updated_at timestamp with time zone NO)도 새 장비에 있음 · 실행 길 = 새 장비의 administrator 가 docker 그룹에 없어 docker 소켓 거절 → root 셸 `usermod -aG docker administrator`(1115 · getent = docker:x:988:administrator) → 그 전에 맺은 접속(1114 22:25)에는 그룹이 안 붙어 `sg docker -c "…"` 로 감싸 실행

> C135-DDL-1 · 배포 앞 · 새 표 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C135-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS image_studio_trials (
  company_id uuid PRIMARY KEY,
  requested_by uuid NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  granted integer NOT NULL DEFAULT 3,
  used_keys text[] NOT NULL DEFAULT '{}'
);
```

### C135-H1 · 한줄로 배포(V3 로그인 팝업 + V3 페이지 + 이미지 스튜디오 무료체험 3회 + 팝업 기록 · 백엔드 + 프론트 · DDL 1 = C135-DDL-1 배포 앞 · ENV 0 = V3_LOGIN_INTRO 비운 채)
- 카드: C135
- 단계: 한줄로 배포
- 선행: 설계 Codex 3R · 목업 Codex 3R · 구현 Codex 3R approve(1115) · 커밋(Harold · 경로를 정해 = scratch/c135/commit-paths.txt · 문안 = scratch/c135/commit-msg.txt · 이 카드의 코드 파일 변경은 전부 C135 줄이고 다른 세션 미커밋 파일에 기대지 않는다 = 1115 git status -vv · import 대조로 확인 → 커밋은 이 카드만 따로 선다 · tp-push 는 쓰지 않는다) → C135-DDL-1 확인 출력 → push(★1115 15:50 차단 = pre-push 가 작업 트리에서 단위 전체를 돌리고 빨간불 1건 = C134 의 의도된 커밋 조건 `journey-selfcheck-set-1115.test.ts` 「통과 표식을 찍는 문장은 CT 한 곳」 · 걸린 줄 = routes/ai.ts 4545행 인라인 · 시험 파일도 routes/ai.ts 도 이 커밋에 없다 · 전례 C55 = 그 세션 정리 뒤 재실행 · `--no-verify` 금지 → 처방 1115 16:0x(Harold 「처방을 하고 배포명령어를」) = C134 설계서 §11 의 남은 한 걸음(routes/ai.ts 켜기 전 점검 라우트의 인라인 표식 → CT `pretestAndMark`)을 작업 트리에서 앞당겨 함 · tsc 0 · 단위 전체 821파일 13,237 전부 통과(1115 16:07) · Codex 증분 1R approve · 이 수정은 이 커밋에 없다(C134 커밋에 실린다) → `git push origin 03e5d935:main` = 이 커밋만)
- 기대: 설계서 docs/2026-11-15-v3-popup-trial-design.md §10 · 로그인 화면 = 종전 인증 안내 창 그대로(스위치 꺼짐) · 요금제 미가입 + 아직 신청하지 않은 회사의 로그인 직후 창 = 무료체험 창(그 밖의 회사 = 종전 소개 창) · 무료체험을 신청하지 않은 미가입 회사의 이미지 스튜디오 = 종전 요금제 안내 그대로 · 유료 회사 · 30일 AI 체험 중인 회사 = 변화 0(체험 표를 읽지도 않는다) · 직접발송 · 과금 경로 무접촉
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep studioTrialGate ≥ 1 · reserveStudioTrial ≥ 1 · loadStudioTrials ≥ 1 · v3LoginIntroOn ≥ 1 · 프론트 dist 에 about-v3.html 과 v3/poster-serum.jpg 가 있다 · curl -s https://hanjul.ai/api/public/intro/v3-login = {"success":true,"on":false} · curl -sI https://hanjul.ai/about-v3.html 첫 줄 = 200(정적 파일이 그대로 나간다 = 미검증 → 이 값으로 확인) · 재시작 뒤 에러 로그에 studio-trial · image_studio_trials 0줄
- 결과: 1115 16:2x ~ 16:3x 배포(Harold) · push a7426275..03e5d935(이 커밋만) · 서버 pull Fast-forward 57 files · 백엔드 build:safe → 프론트 build:safe → pm2 reload targetup-backend(세 줄을 이어 실행 · 빌드 출력은 받지 못함 · 적재 확인 줄 없이 재시작이 나감 → 뒤 확인 loading=0) · 서버 확인(16:4x) = HEAD 03e5d935 · dist 에 studioTrialGate · reserveStudioTrial · loadStudioTrials · v3LoginIntroOn 각 2파일 · targetup-backend online ↺ 1 · 에러 로그 220줄 중 studio-trial · image_studio_trials 0줄 · 운영 주소 실측(16:37) = /api/public/intro/v3-login {"success":true,"on":false} · /about-v3.html 200 제목 「한줄로 V3」 23,996B · /v3/poster-serum.jpg image/jpeg 51,022B(커밋 파일 크기와 같다) · **배포 직후 접수** = 로그인 화면 인증 안내 창이 반투명하고 뒤 화면이 비쳐 보임(Harold 캡처) → 원인 · 처방 = 설계서 §12-5 → C135-H2

### C135-S1 · 실측(미가입 시험 계정 · 무료체험 한 바퀴)
- 카드: C135
- 단계: 사후
- 선행: C135-H1 · 미가입 시험 계정(noplan · 30일 AI 체험이 켜져 있지 않을 것 = 켜져 있으면 무료체험 창 대신 종전 소개 창이 뜬다)
- 기대: 로그인 직후 무료체험 창(누끼 → 포스터 → MMS 장면) → 「무료체험 3회 이용하고 싶습니다」 → 「무료체험 3회가 열렸습니다 · 남은 횟수 3회」 → 이미지 스튜디오로 → 포스터 한 장 만들기 = 머리 줄 「무료체험 2회 남았어요」 → 세 장을 다 만든 뒤 넷째 = 「무료체험 3회를 모두 쓰셨어요」(만들지 않는다) → 만든 포스터 저장 → 직접발송의 MMS 이미지 첨부 「라이브러리에서 가져오기」로 붙는다 → 다시 로그인하면 무료체험 창이 아니라 종전 소개 창
- 확인: SELECT company_id, requested_by, requested_at, granted, cardinality(used_keys) AS used FROM image_studio_trials ORDER BY requested_at DESC LIMIT 5; = 그 회사 한 줄 · used 3 · 슈퍼관리자 「기능 관심 업체」 탭의 「이미지 스튜디오 무료체험 신청 업체」 표에 그 회사 · 만든 포스터 3 / 3장 · 「기능별 관심」에 무료체험 안내 창 줄(뜬 회사 · 체험 신청) · 그 회사의 AI 크레딧 내역에 이미지 스튜디오 차감 줄 0 · 수정(AI 로 고치기)을 누르면 종전 요금제 안내
- 결과: (대기)

### C135-ENV-1 · 로그인 화면 V3 안내 창 켜기(V3_LOGIN_INTRO = on)
- 카드: C135
- 단계: ENV
- 선행: C135-H1 · V3 단계 기능(상품 반응 · 기본 여정 한 번에 · 업종 평균)을 고객사에 연 뒤(C133-ENV-1 의 다음 단계 = 고객사로 넓힌 뒤 · 안 연 기능을 로그인 전에 소개하지 않는다)
- 의미 바꿈: 예(모든 고객사 로그인 화면의 안내 창이 인증 안내 창 → 한줄로 V3 안내 창 다섯 장면 · 인증 안내는 다섯째 장면과 「인증 안내 전체 보기」로 남는다 · 슈퍼관리자 화면 · 점검 안내 창이 뜨는 동안은 그대로 · 비우면 종전 인증 안내 창으로 돌아간다)
- 기대: ENV 값 on(그 밖의 값 · 빈 값 = 꺼짐) · 비밀값 아님
- 확인: restart --update-env 뒤 curl -s https://hanjul.ai/api/public/intro/v3-login = {"success":true,"on":true} · 로그인 화면에 V3 안내 창 · 「V3 자세히 보기」 = /about-v3.html · 「오늘 하루 보지 않기」를 누르면 그날 다시 뜨지 않는다
- 결과: 1115 18:3x 켬(Harold 「왜 안바뀌냐고」 = 선행의 「V3 를 고객사에 연 뒤」를 Harold 지시로 앞당김) · packages/backend/.env 에 V3_LOGIN_INTRO=on(한 줄 · 값 출력 0) → 적재 0건 확인 → pm2 restart targetup-backend --update-env · 운영 실측 18:34 = /api/public/intro/v3-login {"success":true,"on":true} · 남은 확인 = 로그인 화면의 V3 안내 창(Harold 화면) · 끄기 = 그 줄을 지우거나 값을 비우고 같은 재시작(답을 받는 즉시 종전 인증 안내 창)

### C135-H2 · 한줄로 배포(로그인 화면 안내 창을 첫 그림부터 띄움 · 배포 직후 접수 고침 · 프론트만 · DDL 0 · ENV 0)
- 카드: C135
- 단계: 한줄로 배포
- 선행: C135-H1 · Codex approve · 커밋(Harold · 경로를 정해 = scratch/c135/fix-paths.txt · 문안 = scratch/c135/fix-msg.txt · tp-push 는 쓰지 않는다) → push(이 커밋만)
- 기대: 설계서 docs/2026-11-15-v3-popup-trial-design.md §12-5 · 로그인 화면의 안내 창이 로그인 화면의 첫 그림과 함께 뜬다(답을 기다렸다가 뒤늦게 나타나지 않는다) · 스위치가 꺼진 지금 = 종전 인증 안내 창 · 배포 전(a7426275)과 같은 동작 · 백엔드 변경 0(시험 파일만) = 재시작 없음
- 확인: 서버 HEAD · 프론트 build:safe · 운영 로그인 화면을 강력 새로고침해 안내 창이 로그인 화면과 함께 뜨고 반투명 장면이 남지 않는다(Harold 화면) · 그 브라우저의 localStorage v3LoginIntroOn = 0
- 결과: 1115 18:1x 배포(Harold) · 커밋 ae0d30c2(6 files) · push 03e5d935..ae0d30c2(이 커밋만) · 서버 pull → 백엔드 build:safe → 프론트 build:safe(출력 = lazy 청크 게이트 통과 55건 · 비literal 동적 import 0건 · 빌드 성공 + atomic swap) → pm2 reload targetup-backend(백엔드 운영 코드 변경 0 · 런북에 없는 재시작 한 번) · 운영 실측(18:13 ~ 18:2x) = index.html Last-Modified 16:19:34 → 18:14:36 KST · 번들 index-BWo8CEyL.js → index-Vbw1KjnA.js · 로그인 입력 칸과 안내 창이 그려진 시각의 차 13 ~ 14ms → 0.00ms(4회 · 창 안 MutationObserver) · 새 판을 받은 창의 localStorage v3LoginIntroOn = 0 · Harold 화면 캡처(18:2x) = 인증 안내 창이 선명하게 그려짐

### C135-H3 · 한줄로 배포(로그인 화면 V3 안내 창의 넘김 = 마우스 멈춤 걷음 + 장면 시간 줄임 · 프론트만 · DDL 0 · ENV 0)
- 카드: C135
- 단계: 한줄로 배포
- 선행: C135-H2 · C135-ENV-1(켜짐) · Codex approve · 커밋(Harold · 경로를 정해 = scratch/c135/pace-paths.txt · 문안 = scratch/c135/pace-msg.txt · tp-push 는 쓰지 않는다) → push(이 커밋만)
- 기대: 설계서 docs/2026-11-15-v3-popup-trial-design.md §12-6 · 로그인 화면 V3 안내 창이 마우스가 창 위에 있어도 넘어간다 · 장면 시간 5 · 5.5 · 6 · 5.3 · 4초(한 바퀴 25.8초) · 멈춤 단추 · 움직임 줄이기는 종전 그대로 · 백엔드 변경 0(시험 파일만) = 재시작 없음
- 확인: 서버 HEAD · 프론트 build:safe(빌드 성공 + atomic swap) · 운영 로그인 화면을 강력 새로고침해 마우스를 창 위에 둔 채 장면이 5초 안팎마다 넘어간다(Harold 화면)
- 결과: 1116 07:2x 배포(Harold) · 커밋 a2b6aeb2(6 files) · push ae0d30c2..a2b6aeb2(1115) · 서버 확인(1116) = pull 전 HEAD ae0d30c2 · data-ms 7500 → pull → 백엔드 build:safe → 프론트 build:safe → pm2 reload(백엔드 운영 코드 변경 0 · 런북에 없는 재시작 한 번 · 빌드 출력은 받지 못함) · 운영 실측(1116 07:2x) = index.html Last-Modified 1115 18:14:36 → 1116 07:24:39 KST · 번들 index-Vbw1KjnA.js → index-jC5WBL_Q.js · 운영 V3 안내 창의 장면 시간 5000 · 5500 · 6000 · 5300 · 4000 · 창에 마우스가 올라온 채로 잰 넘김 시각 5.0 · 10.6 · 16.6 · 21.9 · 25.9초(hold 없음) · 남은 확인 = Harold 화면

### C136-H1 · 한줄로 배포(배포 가 = 소개 내용을 로그인 뒤로 · 로그인 화면 V3 안내 창 · 공개 V3 페이지 · 그림을 서버 보관으로 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C136
- 단계: 한줄로 배포
- 선행: 설계 Codex 4R · 목업 Codex 2R · 구현 Codex approve · 커밋(Harold · 경로를 정해 = scratch/c136/a-paths.txt · 문안 = scratch/c136/a-msg.txt · 이 배포의 파일은 다른 카드의 미커밋 파일과 겹치지 않는다 · tp-push 는 쓰지 않는다) → push(이 커밋만)
- 기대: 설계서 docs/2026-11-16-c136-proposal-kit-trial-design.md §2 · §12 · 로그인 화면의 안내 창 = 종전 인증 안내 창(V3 안내 창 0) · 로그인 직후 창 = 한줄로 V3 장면 창(장면 넷 · 계정당 최대 3번 · 새 판이라 옛 소개 창을 다 본 계정에도 뜬다) · 무료체험 창은 대상 · 횟수 그대로 · 창의 글과 그림은 로그인 뒤에만 내려간다 · ENV V3_LOGIN_INTRO 는 읽는 코드가 없어진다(지워도 되고 남겨도 무해)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep peekIntro ≥ 1 · gatedImageFile ≥ 1 · 서버에 packages/backend/assets/gated/v3 그림 12장 · curl -s -o /dev/null -w "%{http_code}" https://hanjul.ai/api/plans/gated/img/poster-serum.jpg = 401(로그인 없이 못 받는다) · curl -sI https://hanjul.ai/v3/poster-serum.jpg 의 content-type 이 image 가 아니다 · curl -s https://hanjul.ai/about-v3.html 에 「마케터가 하던 일을」이 없다 · curl -s https://hanjul.ai/api/public/intro/v3-login = 404 · 로그인 화면을 강력 새로고침하면 인증 안내 창 · 로그인하면 장면 창
- 결과: 1116 11:3x 배포(Harold) · push 8e7ec2c6..50b50da1(11:22 · push 전 검사 통과) · Harold 가 실행했다고 알려 준 서버 명령 = git pull → 백엔드 build:safe → 프론트 build:safe → pm2 reload targetup-backend(빌드 출력 · 적재 0건 줄은 받지 못함 = 머리의 deployed_head 는 올리지 않음) · 받은 서버 확인 출력 = HEAD 50b50da1 · online · dist peekIntro 3 · gatedImageFile 2 · 서버 보관 그림 12장 · 옛 공개 파일 0 · /api/plans/v3-intro/peek 401 · /api/plans/gated/img/poster-serum.jpg 401 · /api/public/intro/v3-login 404 · /v3/poster-serum.jpg content-type text/html(그림 아님) · about-v3 문구 0 · 에러 로그 새 종류 0 · 운영에서 noplan 계정 로그인 뒤 장면 창이 그림과 함께 뜸(Harold 캡처) · 남은 확인 = 로그인 화면을 강력 새로고침했을 때 인증 안내 창만 뜨는지(Harold 화면) · 이 배포 뒤 접수 = 카드 C138(장면 창 숨김 단추 · 무료체험 입구)

### C136-DDL-1 · 제작 대행 체험 표(설계서 docs/2026-11-16-c136-proposal-kit-trial-design.md §8) · ★ 배포 나 앞
- 카드: C136
- 단계: DDL
- 선행: 없음(배포 나의 코드 앞 · 배포 가와는 무관 = 먼저 실행해도 무해 · 새 표 · 표가 없으면 제안 페이지의 신청 · 상태 주소만 503 DB_MIGRATION_PENDING)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'proposal_trials' ORDER BY ordinal_position;
- 확인: 스물다섯 줄 · company_id uuid NO · requested_by uuid NO · requested_at timestamp with time zone NO · src character varying YES · channel character varying NO · brief text NO · extra text YES · notify_phone character varying YES · photo_urls ARRAY NO · status character varying NO · produce_token uuid YES · produce_beat_at timestamp with time zone YES · produce_error text YES · kit jsonb NO · revision integer NO · garbage jsonb NO · produced_at timestamp with time zone YES · delivered_at timestamp with time zone YES · delivered_by uuid YES · notify_tries integer NO · notify_tried_at timestamp with time zone YES · notified_at timestamp with time zone YES · opened_at timestamp with time zone YES · used_at timestamp with time zone YES · updated_at timestamp with time zone NO
- 결과: 1117 09:0x Harold 실행(새 장비 .62 · C133-P0 · C133-DDL-6 · C133-DDL-7 과 psql 한 번 · ON_ERROR_STOP · 원장 블록 글자 그대로 · push 앞) = SET · CREATE TABLE · 확인 = information_schema 칸 수 proposal_trials 25(칸별 꼴은 따로 보지 않음 · 칸 수가 기대와 같음)

> C136-DDL-1 · 배포 나 앞 · 새 표 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C136-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS proposal_trials (
  company_id uuid PRIMARY KEY,
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  src varchar(64) NULL,
  channel varchar(8) NOT NULL,
  brief text NOT NULL,
  extra text NULL,
  notify_phone varchar(20) NULL,
  photo_urls text[] NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'requested',
  produce_token uuid NULL,
  produce_beat_at timestamptz NULL,
  produce_error text NULL,
  kit jsonb NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 0,
  garbage jsonb NOT NULL DEFAULT '[]',
  produced_at timestamptz NULL,
  delivered_at timestamptz NULL,
  delivered_by uuid NULL,
  notify_tries integer NOT NULL DEFAULT 0,
  notify_tried_at timestamptz NULL,
  notified_at timestamptz NULL,
  opened_at timestamptz NULL,
  used_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

### C136-H2 · 한줄로 배포(배포 나 = 제안 페이지 /proposal + 제작 대행 체험 + 슈퍼관리자 「제안 체험」 탭 · 백엔드 + 프론트 · DDL 1 = C136-DDL-1 배포 앞 · ENV 0)
- 카드: C136
- 단계: 한줄로 배포
- 선행: C136-H1 · C136-DDL-1 · 구현 Codex approve · **C133 C + D · C134 커밋 뒤**(App.tsx · Dashboard.tsx · AdminDashboard.tsx · app.ts 에 그 카드들의 미커밋 변경이 함께 있어 경로 커밋으로 가를 수 없다 · ★1116 저녁 = C134 는 f01c711f 로 커밋 끝 · 그 커밋의 파일 목록에 네 파일 없음 = 네 파일은 그대로 미커밋 → 남은 선행 = C133 C + D 커밋) · 커밋(Harold · 경로를 정해 = scratch/c136/b-paths.txt · 문안 = scratch/c136/b-msg.txt · tp-push 는 쓰지 않는다) → push(이 커밋만)
- 기대: 설계서 docs/2026-11-16-c136-proposal-kit-trial-design.md §3 ~ §7 · 로그인 없이 /proposal?src=값 을 열면 한 줄과 로그인 단추만 · 로그인하면 제안 페이지로 돌아온다 · 사진 3 ~ 4장 + 한 줄 + 보낼 방식으로 신청(회사당 한 번) → 기계 제작(포스터 3 · 문안 3 · 모바일 DM 1 · 통신사 스팸 검사) → 슈퍼관리자 「제안 체험」 탭에서 확인 · 전달 → 담당자에게 문자 → 완성본 화면의 「명단만 올려 보내기」 = 직접발송 작성 화면에 문안 · 포스터가 채워진 채 열린다 · 신청하지 않은 회사 = 화면 · 동작 변화 0 · 발송 · 과금 코드 무수정
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep startProposalProduce = dist/utils/proposal-trial.js 정의 · dist/routes/proposal.js 호출 · deliverProposalKit ≥ 1 · 로그인 없이 https://hanjul.ai/proposal?src=test 를 열어 한 줄과 로그인 단추만 보이는지 · curl -s -o /dev/null -w "%{http_code}" https://hanjul.ai/api/plans/proposal = 401
- 결과: 1117 09:18 배포 끝(C133-H2 · H3 와 한 배포 · 커밋 35cdad33 · 앞서 C136-DDL-1) · 서버 HEAD 35cdad33 · online · dist grep 파일 수 startProposalProduce 3 · deliverProposalKit 3 · curl /api/plans/proposal = 401 · 에러 로그 Unknown column · does not exist 0 / 미확인 = 로그인 없이 /proposal?src=test 화면(한 줄과 로그인 단추만) · C136-S1 실측

### C136-S1 · 실측(인비토 시험 회사 · 제작 대행 체험 한 바퀴)
- 카드: C136
- 단계: 사후
- 선행: C136-H2 · 인비토 시험 회사 계정(도달 불가 합성 번호 회사 · 등록 발신번호가 있을 것)
- 기대: /proposal?src=invito-test 를 로그인 없이 열기 → 로그인 → 제안 페이지 → 사진 3장 + 한 줄 + MMS 로 신청 → 제작 중 화면 → 슈퍼관리자 「제안 체험」 탭에 그 회사가 「확인 대기」 · 포스터 3 · 문안 3(검사 결과) · 모바일 DM → 「담당자에게 전달」 → 알림 문자 「보냄」 → 담당자 화면이 완성본 → 「명단만 올려 보내기」 = 직접발송 작성 화면에 문안 · 포스터 · 「보내기 누름」 기록
- 확인: SELECT company_id, status, revision, jsonb_array_length(garbage) AS garbage, notify_tries, notified_at IS NOT NULL AS notified, opened_at IS NOT NULL AS opened, used_at IS NOT NULL AS used FROM proposal_trials ORDER BY requested_at DESC LIMIT 5; = 그 회사 한 줄 · status delivered · garbage 0 · notified t · opened t · used t · 제작 뒤 SELECT COUNT(*) FROM ai_credit_transactions WHERE company_id = '그 회사' AND created_at > '신청 시각'; = 0(크레딧 원장 무접촉) · 스팸 검사 차감 0(spam_filter_tests 의 그 검사 source = 무료 자동 검사 표시값) · 모바일 DM 칸이 「만들지 못함」이면 pm2 로그의 [proposal-trial] 모바일 DM 발행 잠금 줄(code · 사유)을 적는다(실제 조립된 DM 이 첫 발행 잠금을 지나는지는 이 실측에서 처음 본다 · 미검증)
- 결과: (대기)

### C137-H1 · 한줄로 배포(재오픈 cmwd36hnr1 · 이메일 대행 건을 다시 그리는 화면의 광고 표기 = 승인 링크 · 발송 결과 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C137
- 단계: 한줄로 배포
- 선행: Codex 구현 approve · 단위 전체 · 실 PG(c137-ad-text-render.pg) · 커밋(Harold · 경로를 정해 = scratch/c137/commit-paths.txt · 문안 = scratch/c137/commit-msg.txt · 이 카드 파일은 다른 카드의 미커밋 변경과 겹치지 않는다 · tp-push 는 쓰지 않는다) → push(이 커밋만)
- 기대: 설계서 docs/2026-11-16-c137-ad-text-render-design.md §4 · 이메일 대행 접수의 승인 링크 = 제목 앞 (광고) 없음 · 「광고 표시와 무료 수신거부 번호는 자동으로 붙습니다」 없음 / 발송 결과 목록 · 상세 = 이메일 대행 캠페인(send_config.adText = false · 1116 실측 3건)의 제목 · 본문에 (광고) · 080 없음 / 그 밖의 건 · 화면 = 종전 글자 그대로(미가입 · 직접발송 회사 변화 0) · 캘린더 · 예약 목록 · 슈퍼관리자 통계는 C137-H2 전까지 종전 그대로
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep campaignAdTextSelect = dist/utils/direct-send-spec.js 정의 · dist/routes/results.js 호출 · 에러 로그 새 종류 0 · 직원 시트 C137-T1
- 결과: 1116 09:4x 배포(Harold) · push a2b6aeb22..7e186fd7b(이 커밋만 · 작업 폴더에 다른 카드 C136 미커밋 작업이 있어 커밋 판 그대로인 임시 작업 폴더 targetup-c137(git worktree · core.autocrlf=false = 줄 끝 LF · node_modules 연결)에서 실 PG 전체 79파일 593건 통과 · 통과 기록 09:31 → 그 폴더에서 push · push 전 검사 통과) · 서버 pull → 백엔드 build:safe → 프론트 build:safe → pm2 reload(적재 확인 줄 없이 · 출력 받지 못함) · 서버 확인 = HEAD 7e186fd7 · dist grep campaignAdTextSelect = direct-send-spec.js 2 · results.js 2 · agency-approve.js 「ad_text === false」 1 · targetup-backend online · uptime 3m · restarts 5 · unstable 0 · script path dist/app.js · 에러 로그 끝 = 5분마다 여정 표식 정리 줄(B-1114-1 · 전부터) + 합성 데이터 안내 = 새 종류 0 · 운영 프론트 = index.html Last-Modified 1116 09:44:25 KST · 번들 index-jC5WBL_Q.js → index-DGcQkAVP.js · 남은 = C137-T1 직원 시트 · C137-H2

### C137-H2 · 한줄로 배포(캘린더 · 예약 목록 · 슈퍼관리자 통계 상세에 표기 칸 · routes/campaigns.ts · routes/admin.ts · 백엔드만 · DDL 0 · ENV 0)
- 카드: C137
- 단계: 한줄로 배포
- 선행: C137-H1 · ★1116 Harold 「캘린더랑 예약 목록도 마저 고치자」 = C133 C + D · C134 커밋을 기다리지 않고 앞당김 · 두 파일의 다른 카드 미커밋 변경은 싣지 않음(작업 트리 diff 를 거꾸로 적용해 HEAD 판을 되살려 blob 해시 대조 → 이 카드 줄만 다시 적용한 패치 scratch/c137/h2.patch 를 index 에만 얹어 커밋) · Codex approve · 커밋 판 임시 작업 폴더에서 실 PG · push
- 기대: 캘린더 문안 · 예약 목록 제목과 문안 수정 칸의 (광고) 표시 · 슈퍼관리자 통계 상세 문안도 이메일 대행 건은 고객 문안 그대로(화면 코드는 C137-H1 에서 이미 표기 칸을 본다 = 칸만 오면 따른다)
- 확인: dist grep campaignAdTextSelect = routes/campaigns.js · routes/admin.js · 직원 시트 C137-T1 에 줄 더함
- 결과: 1116 10:1x 배포(Harold) · 커밋 8e7ec2c6(4 files · 커밋 안 서버 줄 = 이 카드 7줄뿐 · git log -p 확인) · push 7e186fd7b..8e7ec2c6a(임시 작업 폴더 · 실 PG 전체 79파일 593건 통과 10:05 · 첫 실행 8건 실패 = 그 시각 C136 실 PG 전체와 겹침(프로세스 확인) · push 전 검사 통과) · 서버 pull Fast-forward 4 files → 백엔드 build:safe([verify-dist] 통과 · .js 878 · 두 판 3512 일치 · 빌드 성공) → 적재 0건 한 줄(loading=0) → pm2 reload targetup-backend · online · restarts 6 · uptime 5s · 확인 = HEAD 8e7ec2c6 · dist routes/campaigns.js campaignAdTextSelect 1 · routes/admin.js campaignAdTextSelect 1 · 「ad_text: c.ad_text」 1 · 재시작 뒤 에러 로그 새 줄 0(재시작 전 10:09:27 「여정 일시정지 journey=e8cd588b 잔액 부족」 한 줄 = 이 카드와 무관 · 기록만) · 프론트 변경 0 · 남은 = C137-T1 직원 시트

### C137-T1 · 직원 시트(서 팀장 · 접수 화면 그대로 · 시험용 회사 계정 · 받는 번호 = 직원 본인 휴대폰)
- 카드: C137
- 단계: 사후
- 선행: C137-H1
- 기대: 설계서 docs/2026-11-16-c137-ad-text-render-design.md §6 열 줄 전부 맞음
- 확인: 직원 결과(날짜 · 계정 · 사람) · 다름이면 캡처
- 결과: (대기)

### C138-H1 · 한줄로 배포(무료체험 신청 회사의 이미지 스튜디오 입구 통일 · 로그인 뒤 안내 창 둘(장면 창 · 무료체험 안내 창)의 「다시 보지 않기」 제거 · 슈퍼관리자 「기능 관심 업체」 화면 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C138
- 단계: 한줄로 배포
- 선행: 구현 Codex approve · 커밋(Harold · 경로를 정해 = scratch/c138/paths.txt · 문안 = scratch/c138/msg.txt · 이 카드의 코드 파일은 다른 카드의 미커밋 파일과 겹치지 않는다 · tp-push 는 쓰지 않는다) → push(이 커밋만)
- 기대: 설계 기록 docs/2026-11-16-c138-trial-entry-interest-design.md §3 · 무료체험을 신청한 미가입 회사 = AI 오퍼레이터의 「이미지 스튜디오」 카드에 「무료체험」 표시 · 누르면 스튜디오로 들어간다(그 밖 카드 = 종전 자물쇠 · 요금제 안내) · 로그인 뒤 장면 창의 단추 = 「이미지 스튜디오 보기」 · 「다음에 볼게요」 둘 · 무료체험 안내 창도 숨김 단추 없음(신청 단추 아래 「다음에 볼게요」 하나 · Harold 1116 「같이 없앰」) · 슈퍼관리자 「기능 관심 업체」 = 표 하나(무료체험 · 다시 보지 않기 칸) · 보기 · 기능 걸러 보기 · 화면 가로 전체
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep INTRO_DISMISSED_SQL = dist/utils/v3-intro.js 정의 · dist/utils/feature-interest.js 에 loadIntroDismissals 호출 · dist/content/gated/v3-popup.js 에 「이 소개 다시 보지 않기」 0줄 · 「이 안내 다시 보지 않기」 0줄(data-act="dismiss" 0줄) · 에러 로그 새 종류 0
- 결과: 1116 Harold 서버 출력 = pull · 빌드 · 재시작은 C134-H1 과 한 번에(17:05 ~ 17:07 · pull 50b50da1..f01c711f 에 beb01e0e 가 함께 내려감 · 빌드 출력 · 재시작 방식은 그 줄의 결과 = 다른 세션 기록) · push = 50b50da1..beb01e0e(pre-push 통과) · 18:4x 확인 = 서버 HEAD f01c711f · targetup-backend online(재시작 횟수 8) · dist grep INTRO_DISMISSED_SQL 3줄(dist/utils/v3-intro.js) · loadIntroDismissals 1줄(dist/utils/feature-interest.js) · dist/content/gated/v3-popup.js 에 data-act="later" 2줄(같은 파일이 읽히는지 보는 줄) · dismiss 0줄 · 백엔드 판 끼운 시각(dist/.installed) 17:06:04 · 프론트 dist/index.html 17:07:26 · 백엔드 프로세스 시작 17:07:26 = 판을 끼운 뒤 · 에러 로그(203줄 · 00:02:58 ~ 17:08:29) 재시작 뒤 3줄 = 재시작 전에 없던 종류 2 = 둘 다 여정 파일의 줄(utils/journey-executor.ts:455 「남은 적재 단위 → 장부 확인 → 발송 확정」 1 · utils/journey-step-campaign.ts:144 「닫혀 있던 단계 캠페인을 다시 열었다」 1 = C134 의 줄 · 이 카드 커밋 경로에 여정 파일 0) + 있던 종류 1([demo-data]) = 이 카드의 새 종류 0 · 화면 확인 = 미검증(C138-S1)

### C138-S1 · 실측(요금제 미가입 시험 계정 noplan = 무료체험 신청함 · 슈퍼관리자 ceo)
- 카드: C138
- 단계: 사후
- 선행: C138-H1
- 기대: 설계 기록 docs/2026-11-16-c138-trial-entry-interest-design.md §11 열두 줄 전부 맞음(12번은 미신청 미가입 계정이 있을 때만)
- 확인: 결과(날짜 · 계정 · 사람) · 다름이면 캡처
- 결과: 1116 저녁 Harold(계정 noplan · 슈퍼관리자 ceo · 서버 판 f01c711f) 「전부 맞음」 · 다름 0 · 캡처는 받지 않음 · 12번(미신청 미가입 계정이 있을 때만의 줄)을 어느 계정으로 봤는지는 받지 않음 · 직원 시트는 묶음 작업 뒤 한 번(설계 기록 §11)

### C139-H1 · 한줄로 배포(발송결과 메시지 내용 창 제목 + 여정 발송 건 변수 자리 표기 · 백엔드 + 프론트 · DDL 0 · DB 쓰기 0 · ENV 0)
- 카드: C139
- 단계: 한줄로 배포
- 선행: Codex 설계 4R · 구현 3R approve(1116) · 커밋(Harold · 경로 = scratch/c139/paths.txt · 일부 파일 = scratch/c139/partial.patch(git apply --cached) · 문안 = scratch/c139/msg.txt · journey-executor.ts · journey-message-render.ts 는 이 카드 줄만 = 다른 카드 C133 미커밋 덩어리와 한 파일 · journey-message-render.ts 의 C139 판 = 추천 자리 없는 판) → push · ★ 바로 앞 로컬 커밋 91568234(비토 대역 라벨 다시 생성 · 비토엔진 세션 · 1116 22:59 · Harold 요청이라는 전달 = 다음 배포에 함께)가 조상이라 이 push 에 함께 올라간다(Harold 1116 「C139 랑 하위세션에서 같이 배포해달라고 한거랑 같이 배포」) · push 전 단위 시험의 실 PG 통과 기록 대조 = 작업 트리 실 PG 전체 통과가 필요(1116 밤 = C133 나눠 보내기 시험 2건이 발송 창 밖 시각에 실패 · STATUS-FEED C133)
- 기대: 설계서 docs/2026-11-16-c139-results-display-design.md · 테스트발송내역 · 채널통합조회 · 발송 내역의 메시지 내용 창 = 장문 · 그림 줄 · 캠페인에 제목 한 줄 · 알림톡 · 브랜드가 문자로 대체된 줄 = 문자 모양 창 · 받은 글 · 제목 · 그 밖 창 변화 0 · 다음 여정 발송부터 단계 캠페인 행 본문 = 보낸 꼴에서 고객 값만 넣지 않은 글(「%고객명%님」) · 배포 전 여정 행 55 = 옛 글 그대로(설계서 3절) · 미가입 · 직접발송 회사 = 메시지 내용 창 제목 한 줄 말고 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep deliveredViewOf ≥ 1(dist/utils/sms-result-map.js · dist/routes/campaigns.js · dist/routes/results.js) · journeySmsDisplayCopy ≥ 1 · stepCampaignDisplayCopy ≥ 1(dist/utils/journey-executor.js) · 재시작 뒤 에러 로그에 발송 내역 · 테스트 목록 조회 오류(Unknown column) 0 · 91568234 가 함께 내려왔으면 dist/utils/result-code-hanjul-band.generated.js 에 「MIME 형식 오류」 ≥ 1
- 결과: 1117 00:27 배포 끝(Harold 실행 · push = 깨끗한 worktree C:\Users\ceo\projects\targetup-push 에서 · 원격 origin/main = 9f3470e7 · 91568234 함께) · 서버 HEAD 9f3470e7 · 백엔드 dist 빌드 시각 00:27:05 · 프론트 build:safe 성공(lazy 청크 55 실존 · atomic swap) · online(재시작 뒤 35초 확인) · dist grep deliveredViewOf = sms-result-map.js 2 · campaigns.js 2 · results.js 2 · journeySmsDisplayCopy = journey-message-render.js 2 · stepCampaignDisplayCopy = journey-executor.js 1 · 32003 = 「LMS/MMS MIME 형식 오류」 · 에러 로그 Unknown column 0 / ★ 재시작은 적재 0건 한 줄 없이 `pm2 reload` 로 돌았다 → 배포 뒤 PG 실측(00:3x) = preparing · queued · processing 0행 · 최근 45분 failed 0행(sent · completed 54 · 빈 단계 completed 1 뿐) = 재시작에 걸린 적재 없음 / push 앞 막힘 둘(기록) = ① 원래 폴더에서 push 하면 실 PG 통과 기록(사용자 폴더 한 파일 · 폴더 공유)이 새 폴더 판이라 86건 어긋남 ② 새 폴더가 core.autocrlf 로 CRLF 로 풀려 줄 끝 `\n` 을 보는 소스 계약 시험 4건 실패 → 새 폴더 파일을 커밋 바이트(LF)로 되돌림(git 내용 비교 차이 0 · CRLF 로 커밋된 Billing080Modal.tsx 하나만 원래대로) 뒤 실 PG 84파일 666건 · npm test 821파일 13,084건 통과 → push

### C139-S1 · 실측(배포 다음 날 아침 · 인비토 합성 회사 여정 행)
- 카드: C139
- 단계: 사후
- 선행: C139-H1(다음 날 오전 10시 30분 뒤)
- 기대: 배포 다음 날 만든 여정 캠페인 행 = message_content 에 「%」 변수 자리가 있고 고객 이름 0 · 알림톡 행 = 템플릿 원문 · 그날 여정 실행 실패 0
- 확인: SELECT 한 줄(배포 뒤 만든 send_type journey 행의 앞 30자 · 그 칸 판 앞 30자 · 대조) · 직원 시트 = 설계서 6절 두 장(묶음 작업 뒤 한 번)
- 결과: (대기)

### C133-DDL-6 · 나눠 보내기 표 둘(설계서 docs/2026-11-13-hanjul-v3-design.md §6 · §18 「배포 C-3」) · ★ 배포 앞
- 카드: C133
- 단계: DDL
- 선행: 없음(배포 C 의 코드 앞 · 배포 A + B 와는 무관 = 먼저 실행해도 무해 · 새 표 · 표가 없으면 워커는 로그 한 줄 · 화면 길은 503 DB_MIGRATION_PENDING)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, count(*) FROM information_schema.columns WHERE table_name IN ('campaign_split_tests', 'campaign_split_members') GROUP BY table_name ORDER BY table_name;
- 확인: 두 줄 · campaign_split_members 4 · campaign_split_tests 19
- 결과: 1117 09:0x Harold 실행(새 장비 .62 · 배포 C 커밋 b5be4904 뒤 · push 앞 · C133-P0 · DDL-7 · C136-DDL-1 과 psql 한 번 · ON_ERROR_STOP) = SET · CREATE TABLE 둘 · CREATE INDEX 셋 · 확인 = campaign_split_members 4 · campaign_split_tests 19(기대와 같음)

> C133-DDL-6 · 배포 앞 · 새 표 둘 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C133-DDL-6
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS campaign_split_tests (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  user_id uuid NOT NULL,
  status varchar(12) NOT NULL,
  test_pct smallint NOT NULL,
  wait_code varchar(8) NOT NULL,
  start_at timestamptz NOT NULL,
  decide_at timestamptz NOT NULL,
  spec jsonb NOT NULL,
  variants jsonb NOT NULL,
  groups jsonb NOT NULL,
  winner_index smallint NULL,
  verdict varchar(20) NULL,
  result jsonb NULL,
  block_reason text NULL,
  claim_token uuid NULL,
  claimed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_campaign_split_due ON campaign_split_tests (status, decide_at);
CREATE INDEX IF NOT EXISTS idx_campaign_split_company ON campaign_split_tests (company_id, created_at DESC);
CREATE TABLE IF NOT EXISTS campaign_split_members (
  split_id uuid NOT NULL,
  phone varchar(20) NOT NULL,
  customer_id uuid NOT NULL,
  grp smallint NOT NULL,
  PRIMARY KEY (split_id, phone)
);
CREATE INDEX IF NOT EXISTS idx_campaign_split_members_grp ON campaign_split_members (split_id, grp);
```

### C133-H1 · 한줄로 배포(한줄로 V3 배포 A + B · 백엔드 + 프론트 · DDL 3 = C133-DDL-1 · -2 · -4 배포 앞 · 단계 ENV 전부 비운 채)
- 카드: C133
- 단계: 한줄로 배포
- 선행: 62 → 57 전환 · Codex 설계 7R approve · 구현 배포 A 4R approve · 배포 B approve · 커밋(Harold · 다른 세션 파일 뺌) → push · C133-DDL-1 · C133-DDL-2 · C133-DDL-4
- 기대: 설계서 docs/2026-11-13-hanjul-v3-design.md §2 ~ §5 · §18 · 단계 ENV 가 비어 있는 동안 바뀌는 것 = 로그인 소개 창의 내용(전 고객사 · 계정당 최대 3번)과 「켜기 전 점검」 창의 닫기(검증 중 닫기 = 취소 · 켜기 접수 뒤 닫기 = 숨김 · 최대 인원은 켜는 문장이 함께 씀)뿐 · 상품 구역 · 업종 평균 · 추천 칸 셋 · 혜택 칸 · 무료 추정은 닫힘 · 발송 · 과금 경로 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · uptime · dist grep claimIntro ≥ 1 · runProductSignalPass ≥ 1 · snapshotBenchmarks ≥ 1 · parseActivationCaps ≥ 1 · v3FeaturesFor ≥ 1 · 기동 로그 「[product-signal] 워커 시작」 · 「[benchmark] 워커 시작」 각 한 줄 · 재시작 뒤 에러 로그에 새 종류 0
- 결과: 1114 19:30 Harold 서버 출력 = git pull 5b7c709d..38c3671f(52 파일) · 백엔드 build:safe 「[verify-dist] 통과 — .js 876개 문법 · 두 판 3504개 파일 일치」 · 프론트 build:safe 성공 · loading=0 → pm2 restart targetup-backend --update-env · online · uptime 94s · restarts 51 · unstable 0 · dist grep 다섯 이름 각 1 · 기동 로그 워커 시작 두 줄(19:30:01) · 재시작 뒤 에러 로그 새 종류 0(JourneyExecutor 표식 정리 실패 줄은 재시작 전부터 = B-1114-1) · 선행 「62 → 57 전환」 = 하지 않은 채 .62 에 배포(Harold 「배포 시작하자」 · 머리 deployed_head 줄) · 화면 확인(소개 창 · 켜기 전 점검 창 닫기) = 미검증(C133-T1)

### C133-ENV-1 · 사내 회사에 단계 열기(V3_STAGE_PRODUCT_INSIGHT · V3_STAGE_BENCHMARK · V3_STAGE_JOURNEY_PACK = 인비토 회사 id 하나)
- 카드: C133
- 단계: ENV
- 선행: C133-H1
- 의미 바꿈: 예(그 회사에만 성과리포트 「상품 · 검색어 반응」 구역 · 성공률 카드의 업종 평균 줄 · 여정 추천 칸 셋 · 혜택 칸 · 켜기 창 무료 추정이 열린다 · 그 회사의 상품 신호를 밤마다 60일 다시 센다 · 업종 평균 스냅숏은 전 회사의 완료 캠페인 30일을 밤마다 한 번 읽는다(PG 만) · 비우면 전부 닫힘 = 되돌리기)
- 기대: 세 ENV 에 인비토 회사 id(쉼표 없이 하나) · 비밀값 아님
- 확인: restart --update-env 뒤 2분 안 로그 「[benchmark] 첫 채우기 — 스냅숏 N행」 · product_signal_daily 에 그 회사 행 > 0(기동 90초 뒤 첫 채우기) · 인비토 계정 화면에서 구역 · 줄이 보임 · 다른 회사 계정에는 안 보임
- 결과: (일부 · V3_STAGE_JOURNEY_PACK 은 열지 않음 = 설계서 §14 전제 C129-S1 이 B-1114-1 로 닫히지 않음) 1114 Harold 서버 출력 = 사전 확인 v3_lines=0 · 끝 줄바꿈 있음 → .env 에 V3_STAGE_PRODUCT_INSIGHT · V3_STAGE_BENCHMARK = c7c97996-19b3-4e4f-9c45-ce10deab257f 두 줄(백업 사본 없이 덧붙임 · 되돌리기 = 그 두 줄 삭제) · v3_lines=2 · loading=0 → pm2 restart targetup-backend --update-env 19:38:08 · online · uptime 3m · restarts 52 · unstable 0 · 19:40:08 「[benchmark] 첫 채우기 — 스냅숏 121행」(기동 120초 뒤 시작 · 같은 초에 끝) · product_signal_daily = 회사 한 줄(c7c97996) 1,622행 · 상품 62 · 2026-09-16 ~ 2026-11-14 · benchmark_company_daily = 2026-11-14 121행 · 회사 52 · 업종 10 · 에러 로그 [benchmark] · [product-signal] 0줄 · 화면 확인(인비토에 보임 · 다른 회사에 안 보임) = 대기

### C133-P1 · 실측(ENV 뒤 · 읽기 전용 SQL · 그날 하나씩 안내)
- 카드: C133
- 단계: 배포 뒤
- 선행: C133-ENV-1
- 기대: ① 소개 창 = user_intro_acks 의 cardinality(login_marks) 최댓값 ≤ 3 · 「다시 보지 않기」 계정은 그 뒤 늘지 않음 ② 상품 표 = 한 상품의 최근 30일 조회 수가 cdp_events 를 직접 센 값과 같음(같은 KST 경계) ③ 업종 평균 = 스냅숏 날짜 = 오늘 · 회사마다 success_rate 한 행 · 값 0 ~ 1 ④ 묶음 켜기 1회(인비토 · 초안 하나 · 최대 인원을 칸에서 바꿔 켬) = 켜진 여정의 최대 인원 = 화면 값 · 옵션 저장 요청 로그 0
- 확인: 넷 다 일치 · 다르면 멈추고 원인부터
- 결과: (대기)

### C133-M1 · 서버에서 재야 할 사실(설계서 §15 · 읽기 전용 · 하나씩)
- 카드: C133
- 단계: 배포 뒤
- 선행: 62 → 57 전환(배포와 무관하게 잴 수 있다)
- 기대: ① 실패 행의 통신사 칸(mob_company) 채움 비율 = 통신사별 발송 성공률(C133-DDL-5 · 미룸)을 만들 수 있는지 ② 사건이 가장 많은 회사의 30일 product_view · cart_add · search 수와 상품 신호 다시 세기 실행 계획 ③ 조회 · 장바구니 사건의 상품 칸 꼴(items 배열 · 맨 위 칸) 분포 ④ 회사 업종(industry_code) 분포 = 업종마다 5곳이 되는지
- 확인: 값을 설계서 §15 에 적고 · ① 이 「남는다」면 통신사별 성공률 구현 착수 판단 · ② 가 2분을 넘으면 전체 개방(*) 전에 처방
- 결과: (대기)

### C133-S1 · 실측(ENV 뒤 하루)
- 카드: C133
- 단계: 사후
- 선행: C133-ENV-1(하루 뒤)
- 기대: 밤 로그 「[product-signal] 밤 계산 — 다시 센 회사 1 · 지운 회사 0 · 실패 0」(KST 3시대) · 「[benchmark] 밤 계산 — 스냅숏 N행」(KST 4시대) · 두 워커 실패 로그 0
- 확인: 위 로그 · 실패가 있으면 그 줄 그대로
- 결과: (대기)

### C133-P0 · 배포 C 앞 확인(읽기 전용 · 추천 자리 글자가 든 기존 본문 0)
- 카드: C133
- 단계: 사전
- 선행: 없음(배포 C 의 코드 앞)
- 기대: 여정 칸 본문 · 그 스냅숏 · 문안 후보에 「<추천상품」 글자가 든 행 0(배포 C 뒤에는 그 글자가 추천 자리로 읽힌다)
- 확인: 세 수가 전부 0 · SELECT (SELECT count(*) FROM journey_steps WHERE message_template LIKE '%<추천상품%') AS steps, (SELECT count(*) FROM journey_step_snapshots WHERE message_body LIKE '%<추천상품%') AS snaps, (SELECT count(*) FROM journey_step_variants WHERE message_template LIKE '%<추천상품%') AS variants; · 0 이 아니면 그 행을 보고 멈춘다
- 결과: 1117 09:0x Harold 실행(배포 C 커밋 b5be4904 뒤 · 서버 셸에 한글을 넣지 않으려고 '%<추천상품%' 을 같은 값의 U&'%<\CD94\CC9C\C0C1\D488%' 로) = steps 0 · snaps 0 · variants 0

### C133-H2 · 한줄로 배포(한줄로 V3 배포 C = 추천 상품 자리 · 상품 묶음 앞세우기 · 받는 사람용 반응 숫자 · 나눠 보내기 · 백엔드 + 프론트 · DDL 1 = C133-DDL-6 배포 앞 · V3_STAGE_RECO · V3_STAGE_SPLIT 비운 채)
- 카드: C133
- 단계: 한줄로 배포
- 선행: C133-H1(배포 A + B 가 먼저 = 발송 길을 바꾸는 배포는 한 번에 하나) · Codex 구현 C-1 4R · C-2 2R · C-3 3R approve(1114) · 커밋(Harold · 다른 세션 파일 뺌 · 경로 = 설계서 §18 「배포 C + D 커밋 경로」 = C 와 D 한 커밋) → push · C133-P0 · C133-DDL-6
- 기대: 설계서 docs/2026-11-13-hanjul-v3-design.md §5-3 · §5-4 · §6 · §18 · 두 ENV 가 비어 있는 동안 바뀌는 것 = 0(추천 줄 · 상품 묶음의 「관심 상품을 앞에」 칸 · 나눠 보내기 패널과 현황 줄 = 그리지 않음 · 나눠 보내기 주소 = 403 · 워커 = 분당 빈 표 조회 한 번) · 상품 묶음의 「반응 숫자 표시」 칸은 배포 A 의 V3_STAGE_PRODUCT_INSIGHT 를 연 회사에만 보인다 · 발송 · 과금 경로 변화 0(직접발송 배관 파일 무수정)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · uptime · dist grep advanceSplit ≥ 1 · discardSplitStart ≥ 1 · pickRecoIndex ≥ 1 · markRecoFront ≥ 1 · shortenUrlsStrict ≥ 1 · 기동 로그 「[campaign-split-worker] 시작」 한 줄 · 재시작 뒤 에러 로그에 새 종류 0
- 결과: 1117 09:18 배포 끝(Harold 실행 · 배포 D C133-H3 · C136-H2 와 한 배포 · 커밋 b5be4904(C133 C + D) · 35cdad33(C136 나) · push = 깨끗한 worktree 에서 9f3470e7..35cdad33(pre-push 826파일 13,357 통과) · 앞서 C133-P0 0 · 0 · 0 · C133-DDL-6 · DDL-7 · C136-DDL-1) · 서버 HEAD 35cdad33 · 백엔드 dist 빌드 09:16:55 · online(재시작 횟수 10) · dist grep 파일 수 advanceSplit 4 · discardSplitStart 4 · pickRecoIndex 5 · markRecoFront 3 · shortenUrlsStrict 3 · 기동 로그 09:18:43 「[campaign-split-worker] 시작」 한 줄 · 에러 로그(300줄) Unknown column · does not exist 0 / 받지 못한 출력 = git pull · 두 build:safe 출력(성공 여부는 HEAD · dist 빌드 시각 · 워커 기동으로만 봄) · 재시작 줄(적재 0건 한 줄로 돌았는지) · 업무 시간(09:18) 배포 = Harold 결정 · 단계 ENV(V3_STAGE_RECO · V3_STAGE_SPLIT) 빈 채

### C133-ENV-2 · 사내 회사에 단계 열기(V3_STAGE_RECO · V3_STAGE_SPLIT = 인비토 회사 id 하나)
- 카드: C133
- 단계: ENV
- 선행: C133-H2
- 의미 바꿈: 예(그 회사에만 여정 문자의 「추천 상품」 줄 · 상품 묶음의 「관심 상품을 앞에」 칸 · AI 한줄로 결과 창의 「문안을 나눠 보내고 반응 좋은 쪽으로」 패널 · 대시보드 나눠 보내기 현황 줄이 열린다 · 비우면 전부 닫힘 = 되돌리기 · 진행 중인 나눠 보내기는 다음 단계에서 남은 묶음을 보내지 않고 끝난다)
- 기대: 두 ENV 에 인비토 회사 id(쉼표 없이 하나) · 비밀값 아님
- 확인: restart --update-env 뒤 인비토 계정 화면에서 네 자리가 보임 · 다른 회사 계정에는 안 보임
- 결과: (대기)

### C133-P2 · 실측(배포 C · ENV 뒤 · 인비토 회사 = 도달 불가 합성 번호 · 하나씩 안내)
- 카드: C133
- 단계: 배포 뒤
- 선행: C133-ENV-2
- 기대: ① 추천 칸 1개 여정의 실발송 1건 = 받는 글의 추천 자리가 후보 안의 이름 또는 대체 문장 · 차감 1건 ② 상품 묶음(관심 상품을 앞에 켬) 이메일 1통 = 그 고객이 최근에 본 상품이 맨 앞 · 모바일 DM 열람 1회도 같음 ③ 나눠 보내기 1회(문안 2 · 몫 30% · 1시간) = 시험 묶음 캠페인 둘(send_type operator · 문안별 인원 = 확인 창의 수) → 판정 시각 뒤 나머지 캠페인 하나 · campaign_split_tests 한 행 done · campaign_split_members 0행 · 차감 = 세 캠페인의 접수 건수
- 확인: 셋 다 일치 · 다르면 멈추고 원인부터
- 결과: (대기)

### C133-M2 · 서버에서 재야 할 사실(배포 C · 읽기 전용 · 하나씩 · 고객사에 열기 전)
- 카드: C133
- 단계: 배포 뒤
- 선행: C133-H2
- 기대: ① 추천 고르기 조회(product-reco RECO_PICK_SQL)의 실행 계획과 시간 — 상품 신호가 가장 많은 회사 · 그 회사 고객 하나로(이메일은 받는 사람마다 한 번 돈다 · 설계서 §18 C-2 미측정) ② 나눠 보내기 판정 조회(campaign-split SPLIT_DEVICES_SQL)의 실행 계획 — message_click 이 가장 많은 회사 · 최근 6시간 ③ message_click 의 properties.ip 가 기기마다 다르게 찍히는가(최근 100건의 서로 다른 ip 수 · 전부 같은 값이면 누른 기기 수가 user_agent 만으로 묶인다)
- 확인: 값을 설계서 §18 에 적고 · ① 이 받는 사람마다 수십 ms 를 넘으면 회사 값 부분을 발송 한 번에 한 번으로 올리는 처방 뒤에 고객사에 연다 · ③ 이 한 값이면 프록시 설정부터 본다(나눠 보내기를 고객사에 열지 않는다)
- 결과: (대기)

### C133-DDL-7 · 답장 상담 표 넷(설계서 docs/2026-11-13-hanjul-v3-design.md §7 · §18 「배포 D」) · ★ 배포 앞
- 카드: C133
- 단계: DDL
- 선행: 없음(배포 D 의 코드 앞 · 먼저 실행해도 무해 · 새 표 · 표가 없으면 워커는 로그 한 줄 · 화면 길은 503 DB_MIGRATION_PENDING)
- 의미 바꿈: 아니오(새 표 · 옛 코드가 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, count(*) FROM information_schema.columns WHERE table_name IN ('inbound_numbers', 'inbound_messages', 'inbound_settings', 'inbound_kb_items') GROUP BY table_name ORDER BY table_name;
- 확인: 네 줄 · inbound_kb_items 8 · inbound_messages 23 · inbound_numbers 8 · inbound_settings 10
- 결과: 1117 09:0x Harold 실행(새 장비 .62 · 배포 D 커밋 b5be4904 뒤 · push 앞 · C133-DDL-6 과 psql 한 번) = SET · CREATE TABLE 넷 · CREATE INDEX 일곱(유일 색인 하나 포함) · 확인 = inbound_kb_items 8 · inbound_messages 23 · inbound_numbers 8 · inbound_settings 10(기대와 같음)

> C133-DDL-7 · 배포 앞 · 새 표 넷 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

```sql ddl:C133-DDL-7
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS inbound_numbers (
  number varchar(20) PRIMARY KEY,
  company_id uuid NULL,
  first_company_id uuid NULL,
  shared_at timestamptz NULL,
  note varchar(100) NULL,
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inbound_numbers_company_history CHECK (company_id IS NULL OR (first_company_id IS NOT NULL AND company_id = first_company_id)),
  CONSTRAINT inbound_numbers_shared_alone CHECK (shared_at IS NULL OR (company_id IS NULL AND first_company_id IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_inbound_numbers_company ON inbound_numbers (company_id);
CREATE TABLE IF NOT EXISTS inbound_messages (
  id uuid PRIMARY KEY,
  provider_msg_id varchar(100) NOT NULL UNIQUE,
  direction varchar(3) NOT NULL,
  from_phone varchar(20) NOT NULL,
  to_number varchar(20) NOT NULL,
  body text NOT NULL,
  company_id uuid NULL,
  status varchar(16) NOT NULL,
  handled_by varchar(8) NULL,
  kb_item_id uuid NULL,
  draft text NULL,
  note varchar(200) NULL,
  reply_to uuid NULL,
  reply_callback varchar(20) NULL,
  reply_staging_id uuid NULL,
  reply_campaign_id uuid NULL,
  assigned_by uuid NULL,
  ai_called_at timestamptz NULL,
  claim_token uuid NULL,
  claimed_at timestamptz NULL,
  received_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inbound_messages_thread ON inbound_messages (company_id, from_phone, received_at);
CREATE INDEX IF NOT EXISTS idx_inbound_messages_box ON inbound_messages (company_id, status, received_at);
CREATE INDEX IF NOT EXISTS idx_inbound_messages_work ON inbound_messages (status, received_at);
CREATE INDEX IF NOT EXISTS idx_inbound_messages_ai ON inbound_messages (company_id, ai_called_at) WHERE ai_called_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_inbound_messages_ai_reply ON inbound_messages (reply_to) WHERE direction = 'out' AND handled_by = 'ai';
CREATE TABLE IF NOT EXISTS inbound_settings (
  company_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  mode varchar(8) NOT NULL DEFAULT 'auto',
  reply_callback varchar(20) NULL,
  auth_callback varchar(20) NULL,
  daily_cap int NULL,
  notify_phone varchar(20) NULL,
  handoff_text varchar(200) NULL,
  updated_by uuid NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS inbound_kb_items (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  title varchar(60) NOT NULL,
  body varchar(600) NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inbound_kb_company ON inbound_kb_items (company_id, sort);
```

### C133-H3 · 한줄로 배포(한줄로 V3 배포 D = 답장 상담 · 백엔드 + 프론트 · DDL 1 = C133-DDL-7 배포 앞 · V3_STAGE_INBOX · INBOUND_SMS_KEY 비운 채)
- 카드: C133
- 단계: 한줄로 배포
- 선행: C133-H2(배포 C 가 먼저) · Codex 설계 D 3R approve · 구현 Codex approve · 커밋(C 와 한 커밋 · 경로 = 설계서 §18 「배포 C + D 커밋 경로」) → push · C133-DDL-7
- 기대: 설계서 docs/2026-11-13-hanjul-v3-design.md §7 · §18 「배포 D」 · 두 ENV 가 비어 있는 동안 바뀌는 것 = 0(헤더의 「상담함」 · 편집기의 「상담 번호 넣기」 = 그리지 않음 · 상담함 주소 = 403 · 수신 입구 = 404 · 워커 = 분당 빈 표 조회 둘) · 슈퍼관리자에 「답장 상담」 탭이 생긴다(번호 0 · 미배정 0) · 발송 · 과금 경로 변화 0(직접발송 배관 파일 무수정)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · uptime · dist grep receiveInbound ≥ 1 · decideInbound ≥ 1 · sendClaimedReply ≥ 1 · discardSplitStart ≥ 1 · 기동 로그 「[inbound-worker] 시작」 한 줄 · 재시작 뒤 에러 로그에 새 종류 0
- 결과: 1117 09:18 배포 끝(C133-H2 와 한 배포 · 그 줄의 결과 참고) · dist grep 파일 수 receiveInbound 4 · decideInbound 2 · sendClaimedReply 1 · discardSplitStart 4 · 기동 로그 09:18:43 「[inbound-worker] 시작」 한 줄 · 에러 로그 Unknown column · does not exist 0 · V3_STAGE_INBOX · INBOUND_SMS_KEY 빈 채(여는 것 = C133-ENV-3 · Harold 결정 둘 뒤)

### C133-ENV-3 · 답장 상담 열기(V3_STAGE_INBOX = 인비토 회사 id 하나 · INBOUND_SMS_KEY = 수신 배선과 맞춘 열쇠)
- 카드: C133
- 단계: ENV
- 선행: C133-H3 · Harold 수신 배선(공용 수신 번호 발급 · 들어온 문자를 한줄로로 넘기는 길)
- 의미 바꿈: 예(V3_STAGE_INBOX = 그 회사 관리자에게만 상담함이 열린다 · 비우면 닫힘 = 되돌리기 · 받은 글은 남고 자동 답장은 멈춘다 / INBOUND_SMS_KEY = 수신 입구가 열린다 · 비우면 404)
- 기대: V3_STAGE_INBOX 에 인비토 회사 id 하나 · INBOUND_SMS_KEY 는 비밀값(출력하지 않는다 · 설정 여부만 슈퍼관리자 「답장 상담」 탭의 「수신 입구 열쇠 = 설정됨」으로 본다)
- 확인: restart --update-env 뒤 슈퍼관리자 탭에서 열쇠 = 설정됨 · 번호 하나 등록 → 인비토 회사에 묶기 → 인비토 관리자 계정 헤더에 「상담함」 · 담당자 계정과 다른 회사 계정에는 안 보임
- 결과: (대기)

### C133-P3 · 실측(배포 D · ENV 뒤 · 인비토 회사 = 도달 불가 합성 번호 · 하나씩 안내)
- 카드: C133
- 단계: 배포 뒤
- 선행: C133-ENV-3
- 기대: ① 상담 설정 = 켬 · 바로 답장 · 답변 항목 2개 저장(발신 인증 창이 뜨면 통과) ② 슈퍼관리자 「직접 등록」으로 묶인 번호에 문의 1건 → 1 ~ 2분 안에 상담함에 「자동으로 보냄」 답장 한 줄 · 발송결과에 「상담 답장 · ···끝4자리」 캠페인 1건(직접발송 · 광고 아님) · 차감 1건 ③ 「수신거부」 한 건 → 수신거부 메뉴에 그 번호(출처 inbound_sms) · 답장 0 ④ 등록 답변에 없는 문의 1건 → 넘김 문장 1통 + 상담함 「사람 필요」 → 직접 답장 1통 ⑤ 안 묶인 번호로 1건 → 미배정함 → 인비토로 배정 → 그 번호는 「직접 배정 전용」
- 확인: 다섯 다 일치 · 다르면 멈추고 원인부터
- 결과: (대기)

### C133-M3 · 서버에서 재야 할 사실(배포 D · 읽기 전용 · 고객사에 열기 전)
- 카드: C133
- 단계: 배포 뒤
- 선행: C133-P3
- 기대: ① 수신 배선이 넘기는 본문의 칸 이름 · 번호 표기(입구가 받는 from · to · text · receivedAt · providerMsgId 와 같은가 · 같은 문자를 두 번 넘길 때 providerMsgId 가 같은가) ② 상담함 목록 조회(inbound-sms listThreads)의 실행 계획 — 받은 글이 쌓인 뒤 ③ AI 고르기의 정확도(등록 답변 5 ~ 10개 · 문의 20건 · 틀리게 고른 수)
- 확인: 값을 설계서 §18 에 적고 · ① 이 다르면 입구의 본문 읽기를 맞춘 뒤에 · ③ 에서 틀리게 고른 답이 나가면 「초안만」 방식으로만 고객사에 연다
- 결과: (대기)

### C133-T1 · 직원 시트(한줄로 V3)
- 카드: C133
- 단계: 직원 시트
- 선행: C133-ENV-1 · 배포 C · D
- 기대: 설계서 §13 의 직원 지시문(테스트계정 · 도달 불가 번호 · 발송 0)
- 확인: 소개 창 3회 · 다시 보지 않기 · 상품 구역 → 직접발송 명단 · 업종 평균 줄 · 추천 칸 · 혜택 칸 · 켜기 창 추정 · 닫기 두 구간 · 여정 문자의 추천 상품 줄 · 상품 묶음의 반응 숫자와 관심 상품을 앞에 · 나눠 보내기(토글 잠금 이유 · 확인 창 · 시작 안 하기 · 요약 창 · 이어 보내기 · 그만) · 상담함(설정 켜기 · 답변 항목 · 직접 등록한 문의의 자동 답장 · 사람 필요 → 직접 답장 · 답 없이 닫기 · 상담 번호 넣기)
- 결과: (대기 · 로드맵 묶음이 끝난 뒤 한 번)

### C140-DDL-1 · 진단 체험 지급 원장의 진단 id 칸 NOT NULL 해제(설계서 docs/2026-11-17-line-trial-banner-design.md §4-2 (라)) · ★ 배포 앞
- 카드: C140
- 단계: DDL
- 선행: 없음(배포 앞 · 제약만 푼다 · 행을 바꾸지 않는다 · 먼저 실행해도 옛 코드는 언제나 진단 id 를 넣으므로 무해 · 실행 전에 새 코드가 먼저 돌면 배너의 체험 시작 주소만 503 DB_MIGRATION_PENDING)
- 의미 바꿈: 아니오(옛 코드가 이 칸에 NULL 을 넣지 않는다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT is_nullable FROM information_schema.columns WHERE table_name = 'diagnosis_trial_grants' AND column_name = 'diagnosis_id';
- 확인: 한 줄 · YES(실행 전 = NO)
- 결과: 1117 11:5x Harold 실행(.62 · psql 한 번 · ON_ERROR_STOP · 원장 블록 글자 그대로 · 커밋 · push 앞 · C140-P0 뒤) = SET · ALTER TABLE · 확인 SELECT = is_nullable YES(1 row)

> C140-DDL-1 · 배포 앞 · 되돌리기 = 필요 없음(진단 없는 지급 행이 생긴 뒤에는 NOT NULL 로 돌아가지 못한다 · 코드만 되돌린다)

```sql ddl:C140-DDL-1
SET lock_timeout = '3s';
ALTER TABLE diagnosis_trial_grants ALTER COLUMN diagnosis_id DROP NOT NULL;
```

### C140-P0 · 배포 앞 확인(읽기 전용 · 운영 요금제 값 = 배너 문구 「7일 무료」 · 「AI 기능이 열려요」의 근거)
- 카드: C140
- 단계: 사전
- 선행: 없음(C140-DDL-1 과 같은 창에서 먼저)
- 기대: 체험 요금제(TRIAL)의 월 금액 0 · AI 문안 허용 true · 월 크레딧 750 / 미가입(FREE)의 AI 문안 허용 false(설계서 docs/2026-11-17-line-trial-banner-design.md §7 · §9 1 = status/SCHEMA.md plans 절의 0728 · 0915 실측 기록을 배포 전에 다시 본다)
- 확인: SELECT plan_code, monthly_price, ai_messaging_enabled, ai_credits_per_month FROM plans WHERE plan_code IN ('FREE','TRIAL','BASIC') ORDER BY plan_code; · TRIAL 의 월 금액이 0 이 아니거나 AI 문안 허용이 true 가 아니면 배포하지 않고 멈춘다(배너 문구가 사실과 달라진다)
- 결과: 1117 11:4x Harold 서버 출력(.62 · 서버 HEAD=5b2e7690 11-17 09:34 을 같은 줄에서 함께 봄 = 이번 pull 에 딸려 가는 다른 커밋 없음) = BASIC 350000.00 · t · 750 / FREE 0.00 · f · 0 / TRIAL 0.00 · t · 750(3 rows) = 기대와 같음

### C140-H1 · 한줄로 배포(대시보드 한 줄 배너 + 7일 무료체험 · 옛 진단 띠 · 진단 초대 창 걷음 · 백엔드 + 프론트 · DDL 1 = C140-DDL-1 배포 앞 · ENV 0)
- 카드: C140
- 단계: 한줄로 배포
- 선행: C140-P0 · C140-DDL-1(서버에서 먼저 실행하고 결과 칸을 채운 뒤 push) · 설계 Codex 3R · 구현 Codex 2R approve(1117) · 커밋(Harold · 경로 = scratch/c140/paths.txt · 다른 세션의 미커밋 줄과 한 파일인 문서 둘(status/DEPLOY-LEDGER.md · status/STATUS-FEED.md)은 이 카드 줄만 = scratch/c140/docs.patch(git apply --cached) · 문안 = scratch/c140/msg.txt · 이 카드의 코드 파일은 다른 카드의 미커밋 파일과 겹치지 않는다 · tp-push 는 쓰지 않는다) → push(이 커밋만 · push 전 검사의 실 PG 통과 기록 = 1117 11:19 작업 트리 전체 89파일 836건 통과 · 다른 카드 시험 c133-split.pg 261줄이 실행마다 갈려 통과 기록이 안 찍히면 다시 돌린다)
- 기대: 설계서 docs/2026-11-17-line-trial-banner-design.md §4 · 미가입 고객사 관리자의 대시보드 = 옛 진단 띠 자리에 흰 배너(「이번에 알릴 것, 한 줄만 적어 보세요」 · 입력칸 · 「7일 무료로 써 보기」) · 진단 초대 창이 뜨지 않는다 · 한 줄을 적고 누르면 7일 무료체험이 켜지고(진단 체험과 같은 지급 원장 = 회사당 한 번) 직접발송 창 + AI 다듬기 창이 그 한 줄로 열려 초안이 바로 나온다 · 체험 중인 회사 = 같은 배너에 「무료체험 N일 남음」 · 「문자 초안 받기」 · 체험을 이미 쓴 회사 · 유료 회사 · 담당자 계정 = 배너 없음 · 배너를 누르지 않는 회사 = 동작 변화 0 · 발송 · 과금 · 정산 코드 무수정 · 문진 창(도움말의 「이 화면 열기」 · ?open=diagnosis)과 공개 진단은 그대로
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep runLineTrialStart = dist/utils/line-trial.js 정의 · dist/routes/marketing-diagnosis.js 호출 · lineBannerColumnsSql ≥ 1(두 파일) · curl -s -o /dev/null -w "%{http_code}" -X POST https://hanjul.ai/api/marketing-diagnosis/trial/start = 401(로그인 없이) · 재시작 뒤 에러 로그에 does not exist · null value in column 0
- 결과: 1117 12:07 배포 끝(Harold 실행 · 커밋 e3ecc4b9 · 26 files · 앞서 C140-P0 · C140-DDL-1 · push 5b2e7690..e3ecc4b9 = pre-push 통과 · 실릴 커밋 = 이 커밋 하나) · 서버 pull 5b2e7690..e3ecc4b9 Fast-forward 26 files · HEAD e3ecc4b9 · 백엔드 build:safe → 프론트 build:safe → pm2 reload targetup-backend(세 줄을 이어 실행 · 빌드 출력의 [verify-dist] 줄은 받지 못함 = 미확인 · 아래 dist 실측으로 봄) · dist/app.js 12:06 · 프론트 dist/index.html 12:07 · dist grep runLineTrialStart = line-trial.js 2 · marketing-diagnosis.js 1 · lineBannerColumnsSql = 3 · 2 · online · script path dist/app.js · restarts 12 · unstable restarts 0 · uptime 7s → 3m(재시작 횟수 그대로) · curl POST /api/marketing-diagnosis/trial/start = 401 · ★ 재시작은 적재 0건 한 줄 없이 돌았다 → 재시작 7초 뒤 loading=0 · 최근 45분 캠페인 = sent · completed 64 · sent · scheduled 6(failed · preparing · queued · processing 0행) = 재시작에 걸린 적재 없음 · 에러 로그 재시작 뒤 = 12:08:56 [demo-data] 합성 안내 한 줄(09:19 · 09:50 에도 있던 종류) = 새 종류 0 · does not exist · null value in column 0 / 기록만 = 에러 로그 09:16:11 uuid 파싱 오류(routine string_to_uuid · uuid.c 133) 한 건 = 이 배포 전 · 이 카드와 무관 · 원인 미확인 / 미확인 = 화면 · 실제 지급(C140-S1)

### C140-S1 · 실측(요금제 미가입 시험 계정 · 고객사 관리자 · 체험 지급 이력이 없는 회사 · 슈퍼관리자 ceo)
- 카드: C140
- 단계: 사후
- 선행: C140-H1 · 지급 이력이 없는 미가입 시험 회사의 관리자 계정(SELECT 로 그 회사의 diagnosis_trial_grants 0행을 먼저 본다 · 있으면 다른 시험 회사)
- 기대: ① 대시보드에 흰 배너(진단 초대 창 없음) ② 빈 채로 누르면 「한 줄을 먼저 적어 주세요.」 ③ 한 줄을 적고 「7일 무료로 써 보기」 → 「7일 무료체험이 열렸어요.」 알림 · 직접발송 창 + AI 다듬기 창(원문 = 적은 한 줄 · 초안이 바로 나옴 · 요금제 변경 알림이 그 창을 덮지 않음) ④ 안 하나 적용 = 본문에 들어감 ⑤ 직접발송 창을 닫으면 「무료체험이 활성화되었습니다」 알림 한 번 ⑥ 배너가 「무료체험 7일 남음」 · 「문자 초안 받기」로 바뀜 · 다시 한 줄을 넣고 누르면 같은 길(체험이 한 번 더 켜지지 않음) ⑦ 같은 회사의 담당자 계정에는 배너 없음 ⑧ 슈퍼관리자 「기능 관심 업체」에 「대시보드 한 줄 배너」의 뜸 · 누름
- 확인: SELECT g.company_id, g.diagnosis_id IS NULL AS no_diagnosis, g.granted_days, g.granted_by, c.trial_expires_at, UPPER(p.plan_code) AS plan FROM diagnosis_trial_grants g JOIN companies c ON c.id = g.company_id LEFT JOIN plans p ON p.id = c.plan_id WHERE g.granted_by LIKE 'line-banner:%' ORDER BY g.created_at DESC LIMIT 3; = 그 회사 한 줄 · no_diagnosis t · granted_days 7 · plan TRIAL · 만료 = 지급 7일 뒤 · ⑥ 뒤에도 한 줄 그대로 · AI 다듬기 1회 = 체험 크레딧에서 1 차감(SELECT ai_credits_base_remaining FROM companies WHERE id = '그 회사'; = 749) · 문자는 보내지 않는다(발송 0)
- 결과: 1117 12:16 Harold(계정 noplan = 「미가입 테스트(noplan)」 · 관리자 · 실측 전 SELECT = FREE · has_grant f · base 0 · 서버 판 e3ecc4b9) 실제 지급 1건 = 확인 SELECT 한 줄 · company e9846b58 · no_diagnosis t · granted_days 7 · granted_by line-banner:6c78f52f…(사용자 id) · trial_expires_at 2026-11-24 03:16:12(세션 시간대 UTC = 서울 11-24 12:16 = 지급 7일 뒤) · plan TRIAL · base 749(체험 크레딧 750 에서 AI 다듬기 생성 1회 차감 = 넘김의 자동 생성이 운영에서 한 번 돌았다) / ⑧ 뜸 · 누름 기록 = SELECT(audit_logs · featureId line-trial) plan_feature_go 1(03:16:12 UTC = 지급과 같은 시각) · plan_feature_open 3(03:08 ~ 03:20 UTC) + Harold 화면(슈퍼관리자 「기능 관심 업체」 12:2x 캡처) = 기능 거르기에 「대시보드 한 줄 배너 2」 · noplan 줄에 「대시보드 한 줄 배너 2」 · 우주덕유산리조트 줄에 「대시보드 한 줄 배너 1」(= 배포 뒤 실제 미가입 고객사 한 곳에 떴다) / 화면 ① ~ ⑥ = 다름 보고 없음(Harold 가 번호별로 답하지는 않음 · SELECT 로 본 것은 지급 · 차감 · 기록까지) / 같은 캡처에서 새 접수 = 「기능 관심 업체」 화면이 정신없다 · 무료체험이 누구인지 모르겠다(이 카드 밖 · 설계안부터) / ★ noplan = 1124 12:16 까지 체험 요금제 · 그 뒤 미가입으로 돌아가도 제안 모양 배너는 다시 뜨지 않는다(회사당 한 번 소진)

### C141-H1 · 한줄로 배포(슈퍼관리자 「기능 관심 업체」 화면 개편 통합안 · 백엔드 집계 + 프론트 탭 · DDL 0 · ENV 0)
- 카드: C141
- 단계: 한줄로 배포
- 선행: Codex 구현 4R approve(1117) · 커밋(Harold · 경로 = scratch/c141/paths.txt · 다른 세션의 미커밋 줄과 한 파일인 문서 둘(status/DEPLOY-LEDGER.md · status/STATUS-FEED.md)은 이 세션 줄만 = scratch/c141/docs.patch(git apply --cached · C140 배포 · 실측 결과 줄 포함) · 문안 = scratch/c141/msg.txt · tp-push 는 쓰지 않는다) → push(이 커밋만 · push 전 검사의 실 PG 통과 기록 = 1117 13:5x 작업 트리 전체 90파일 842건 통과 · 단위 전체 827파일 13,392건 통과 14:00)
- 기대: 설계 docs/2026-11-17-c141-feature-interest-redesign-design.md §2 · 슈퍼관리자 「기능 관심 업체」 = 맨 위 단계 칸 넷(7일 무료체험 중 · 이미지 체험 신청 · 버튼만 누름 · 보기만 함 · 회사 수와 앞 세 곳 이름) · 처음 = 7일 무료체험 중 회사 목록(곧 끝나는 순 · 남은 날 · 켠 날 · 켠 길과 사람) · 오른쪽 안내별(본 → 누름 → 결과) · 최근 일어난 일 · 줄을 누르면 상세 창 · 관리자 본문 폭 안(화면 끝까지 늘이지 않음) · 고객 화면 · 발송 · 과금 무접촉
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep loadLineTrials = dist/utils/line-trial.js 정의 · dist/utils/feature-interest.js 호출 · TRIAL_BUTTON_FEATURE_IDS ≥ 1(dist/utils/feature-interest.js) · 재시작 뒤 에러 로그에 [feature-interest] 줄 0 · does not exist 0
- 결과: 1118 07:37 끝 · C142 의 pull(서버 HEAD 7d8bb591)에 e549b318 이 함께 실려 같은 build:safe · pm2 reload 로 돎 · Harold 서버 출력 = online · uptime 108s · unstable restarts 0 · dist loadLineTrials = line-trial.js 2 · feature-interest.js 1 · TRIAL_BUTTON_FEATURE_IDS 3(feature-interest.js) · 재시작 뒤 에러 로그 15줄에 [feature-interest] 0 · does not exist 0(전문 = C142-H1 결과)

### C141-S1 · 화면 확인(Harold · 슈퍼관리자 ceo · 「기능 관심 업체」)
- 카드: C141
- 단계: 사후
- 선행: C141-H1
- 기대: ① 7일 무료체험 중 칸에 noplan(1124 12:16 까지 · 「7일 남음」 → 날이 지나며 줄어듦) ② 이미지 체험 신청 칸 = 그동안 신청한 회사 ③ 안내별 「7일 무료체험 배너」 본 · 누름 수가 원장 C140-S1 의 audit_logs 수와 맞음 ④ 보기만 함 칸을 누르면 회사 목록 · 20곳씩 넘김 ⑤ 줄을 누르면 상세 창 · ESC 로 닫힘 ⑥ 글자가 칸을 벗어나지 않음
- 확인: 결과(날짜 · 다름이면 캡처)
- 결과: (대기)

### C142-H1 · 한줄로 배포(오류접수 4건 · 등급 순서 잠금 풀기 · 매일 주기 명시 선택 · 대행 SMS 길이 · 대행 조회 검색 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C142
- 단계: 한줄로 배포
- 선행: Codex 설계 3R · 구현 2R approve(1117) · 커밋(Harold · 다른 세션의 미커밋 줄과 한 파일인 문서 셋(status/BUGS.md · status/STATUS-FEED.md · status/DEPLOY-LEDGER.md)은 이 세션 줄만)
- 기대: [설계서](../docs/2026-11-17-c142-staff-tickets-design.md) §2 · 자동마케팅 · 여정의 등급 순서 잠금 자리마다 [등급 순서 정하기] · 매일 + 같은 대상 = 질문 ③ 「지금 대상에게 매일 보내기」 · 대행 SMS 고치기 칸에 「가장 긴 문장 N / 90바이트」 · 슈퍼관리자 대행발송 내역 날짜 기준(접수일 / 발송일) · 메일 반려 검색
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep `measureAgencyRequestSmsBytes` ≥ 1(dist/utils/agency-send-preview.js) · `repeatAckKey` ≥ 1(dist/utils/automarketing-segment.js) · `mail-rejected` ≥ 1(dist/routes/admin.js) · 재시작 뒤 에러 로그 새 종류 0 · does not exist 0
- 결과: 1118 07:37 끝 · Harold 서버 출력 = HEAD 7d8bb591 · git pull → 백엔드 build:safe → 프론트 build:safe → pm2 reload(적재 0건 조건 없이 실행 · 확인 시점 loading=0) · targetup-backend online · uptime 108s · unstable restarts 0 · dist sms=4 ack=3 rej=1 · 프론트 dist/index.html 2026-11-18 07:37:53 · 재시작 뒤 에러 로그 = [demo-data] 안내 한 줄(재시작 전과 같은 종류) · does not exist 0 · 같은 pull 에 C141 e549b318 이 실림(C141 dist 확인 = C141-H1)

### C142-S1 · 실측(대행 SMS 대기 건 · 길이 막힘 기록)
- 카드: C142
- 단계: 사후
- 선행: C142-H1
- 기대: ① 배포 직후 대기 중 SMS 대행 건 목록(아래 1번) = 이 건들은 다음 검사 · 발송 직전에 명단 전원으로 다시 잰다 ② 90바이트를 넘는 건이면 그 시각에 test_failed + 이력 sms_bytes(아래 2번) + 담당자 문자 한 통(「문자(SMS) 길이를 넘는 문장이 있어」) · 11.20 11:30 테스트1.xlsx(인비토 · 91바이트) = 11.20 09:30 최종 검사에서 멈춤 ③ 길이 안의 건 = 종전 그대로
- 확인: 서버 셸 한 줄 둘(PG) ① `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT r.id, c.company_name, r.status, r.requested_at, r.file_name FROM agency_send_requests r JOIN companies c ON c.id = r.company_id WHERE r.message_type = 'SMS' AND r.status IN ('received','testing','awaiting_approval','reapproval','approved','final_testing') ORDER BY r.requested_at;"` ② `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT e.request_id, e.created_at, e.payload FROM agency_send_events e WHERE e.kind = 'test_failed' AND e.payload->>'reason' = 'sms_bytes' ORDER BY e.created_at DESC LIMIT 20;"`
- 결과: ① 1118 07:4x Harold 서버 출력 = 대기 SMS 대행 2건 · 금강제화 「[금강제화] 대리점 SALE SMS(11.20).xlsx」 approved · 11.20 10:00(최종 검사 08:00 부터 = 발송 시각 2시간 전) · 주식회사 인비토 「테스트1.xlsx」 approved · 11.20 11:30(최종 검사 09:30 부터) · 남은 = ②(11.20 09:30 뒤 · 인비토 건 test_failed sms_bytes 1행 + 담당자 문자 · 금강제화 건은 90 안이면 종전대로 발송)

### C143-H1 · 한줄로 배포(SMS 90바이트 전 발송 길 + 관리자 고정 상한 목록 다섯 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C143
- 단계: 한줄로 배포
- 선행: Codex 설계 4R · 구현 4R approve(1118) · 커밋 1f59f662(1118 Harold · 47파일 · 공유 문서 셋은 이 세션 줄만 = scratch/c143/docs.patch)
- 기대: [설계서](../docs/2026-11-18-c143-sms-length-admin-lists-design.md) §2 · 넘는 SMS 글 = 쓰는 자리마다 400 · 막힘 문장(「SMS는 90바이트까지」) · 여정은 그 고객만 실패 sms_too_long · 적재 CT 가 넘는 줄을 빼고 그 몫 환불 · 직접발송 창 「SMS로 보내기(넘는 분 제외)」 · 자동마케팅 승인 카드 「발송비 · LMS」(올린 안) · 관리자 목록 다섯 「최근 N건만 보여요」
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep `smsRowOverLimit` ≥ 1(dist/utils/sms-queue.js) · dist/utils/sms-length.js 있음 · `finalCosts` ≥ 1(dist/utils/continuous-operator.js) · `SMS_TOO_LONG` ≥ 1(dist/routes/spam-filter.js) · 재시작 뒤 에러 로그 새 종류 0 · does not exist 0
- 결과:

### C144-P0 · 배포 앞 확인(읽기 전용 · JBN 판을 만들 공개 유료 요금제 · plans 칸 · 제약)
- 카드: C144
- 단계: 사전
- 선행: 없음
- 기대: ① 활성 유료 요금제 = STARTER 150000 · BASIC 350000 · PRO 1000000 · BUSINESS 3000000 · ENTERPRISE 5500000 다섯 줄(설계서 docs/2026-11-18-c144-jbn-special-price-design.md §2-2 · status/SCHEMA.md plans 절 0728 기록) ② plans 에 partner_code · base_plan_id 칸이 아직 없다 ③ plans 제약 = 새 행을 막을 CHECK 없음(PK · plan_code UNIQUE)
- 확인: 서버 셸 한 줄 셋(PG) ① `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT plan_code, plan_name, monthly_price, ai_credits_per_month, is_active FROM plans WHERE is_active AND monthly_price > 0 ORDER BY monthly_price;"` ② `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'plans' ORDER BY ordinal_position;"` ③ `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'plans'::regclass;"` · ① 이 다섯 줄이 아니거나 ② 에 두 칸이 이미 있으면 멈춘다
- 결과: 1118 Harold 서버 출력(administrator@invito) = ① 다섯 줄 STARTER 150000.00 300 · BASIC 350000.00 750 · PRO 1000000.00 2400 · BUSINESS 3000000.00 7800 · ENTERPRISE 5500000.00 16500 · 전부 t ② 31칸 · partner_code · base_plan_id 없음(실 PG 시험 DB t_tpl_closed 31칸 · 타입 · 기본값과 같음 · created_at = timestamp without time zone) ③ plans_pkey PRIMARY KEY (id) · plans_plan_code_key UNIQUE (plan_code) 둘 = 기대와 같음

### C144-H1 · 한줄로 배포(JBN 특별가 · 공개 신청 페이지 · 「JBN 회원」 탭 · 백엔드 + 프론트 · DDL 1 + DML 1 = 배포 뒤 · ENV 0)
- 카드: C144
- 단계: 한줄로 배포
- 선행: C144-P0 · 설계 Codex 3R approve(1118) · 구현 Codex 3R approve(1118) · 커밋(Harold · 다른 세션의 미커밋 줄과 한 파일인 문서(status/DEPLOY-LEDGER.md · status/STATUS-FEED.md · status/SCHEMA.md)는 이 카드 줄만)
- 기대: 설계서 §7 · 재시작 뒤 공개 요금표 그대로(JBN 행은 아직 없다) · GET /api/public/jbn/plans = 503 DB_MIGRATION_PENDING(DDL 전 정상)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep `PUBLIC_CATALOG_PLAN_SQL` 파일 5 = .js 4(utils/plan-guard.js · routes/plans.js · utils/marketing-diagnosis-store.js · utils/free-messaging.js) + 타입 선언 utils/plan-guard.d.ts · curl /api/public/jbn/plans = 503 DB_MIGRATION_PENDING(DDL 전 정상)
- 결과: 1118 Harold 실행(push 8bfd3637 · 서버 git reflog = HEAD@{0} pull Fast-forward 1f59f662 → 8bfd3637 = 이번 pull 은 C144 한 커밋 · C143 1f59f662 는 그 전 pull HEAD@{1} 에서 받음(C143-H1 결과 칸 비어 있음 = 그 카드 몫 · 기록만) · 서버 git pull → 백엔드 build:safe → 프론트 build:safe → pm2 reload targetup-backend · 빌드 출력의 [verify-dist] 줄과 적재 0건 한 줄은 받지 못함 = 미확인 · 아래 실측으로 봄) · pm2 describe = online · restarts 16 · unstable restarts 0 · uptime 4s · script path dist/app.js · dist grep PUBLIC_CATALOG_PLAN_SQL = 5(routes/plans.js · utils/plan-guard.js · utils/plan-guard.d.ts · utils/free-messaging.js · utils/marketing-diagnosis-store.js) · curl https://hanjul.ai/api/public/jbn/plans = 503 DB_MIGRATION_PENDING(DDL 전 정상) · 에러 로그 재시작(13:54:16) 뒤 = 13:55:17 [demo-data] 합성 안내 한 줄(전에도 있던 종류) = 새 종류 0 · 기동 로그 13:54:16 「[jbn] 보관 기한 워커 시작(1분 뒤 + 24시간)」 · 1분 뒤 첫 정리는 표 없음 = 조용히 넘김(오류 줄 0) / 기록만 = 재시작 전 10:30 AI Operator target-recipients SEGMENT_UNAVAILABLE 409(등급 순서 미설정 안내 · 이 카드와 무관)

### C144-DDL-1 · plans 제휴 칸 둘 + JBN 신청 표(설계서 §2-1) · ★ 배포 뒤
- 카드: C144
- 단계: DDL
- 선행: C144-H1(새 코드가 먼저 돈다 = 옛 코드가 도는 동안 JBN 행이 공개 목록에 섞이지 않는다 · DDL 전 새 코드 = 칸이 없으면 공개 목록 그대로 · JBN 주소만 503)
- 의미 바꿈: 아니오(칸 · 표 추가만 · 기존 행의 partner_code NULL = 공개 그대로)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name FROM information_schema.columns WHERE table_name = 'plans' AND column_name IN ('partner_code', 'base_plan_id'); SELECT table_name FROM information_schema.tables WHERE table_name = 'jbn_applications';
- 확인: 칸 두 줄 · 표 한 줄
- 결과: 1118 Harold 실행(psql 한 번 · here-document <<'SQL' · ON_ERROR_STOP · 원장 블록 글자 그대로 · C144-H1 뒤) = SET · ALTER TABLE · ALTER TABLE · DO · CREATE TABLE · CREATE INDEX · CREATE INDEX · 확인 SELECT = jbn_applications 17칸(id ~ created_at · 기본값 memo '' · status pending · created_at now()) + plans partner_code · base_plan_id(NULL 허용) = 19줄 = 기대와 같음

> C144-DDL-1 · 배포 뒤 · 되돌리기 = 코드를 내린 뒤에만(C144-RB-1 먼저 · JBN 행을 쓰는 회사가 없을 때) DROP TABLE jbn_applications; DELETE FROM plans WHERE partner_code IS NOT NULL; ALTER TABLE plans DROP CONSTRAINT plans_partner_base_pair, DROP COLUMN base_plan_id, DROP COLUMN partner_code;

```sql ddl:C144-DDL-1
SET lock_timeout = '3s';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS partner_code varchar(20);
ALTER TABLE plans ADD COLUMN IF NOT EXISTS base_plan_id uuid REFERENCES plans(id);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plans_partner_base_pair') THEN
    ALTER TABLE plans ADD CONSTRAINT plans_partner_base_pair CHECK ((partner_code IS NULL) = (base_plan_id IS NULL));
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS jbn_applications (
  id uuid PRIMARY KEY,
  company_name varchar(60) NOT NULL,
  owner_name varchar(30) NOT NULL,
  nickname varchar(40) NOT NULL,
  phone varchar(20) NOT NULL,
  interest_plan_code varchar(20),
  consult_method varchar(10) NOT NULL CHECK (consult_method IN ('phone', 'visit', 'video')),
  memo text NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  status_reason text,
  status_by_label varchar(100),
  status_at timestamptz,
  company_id uuid REFERENCES companies(id) ON DELETE SET NULL,
  linked_by_label varchar(100),
  linked_at timestamptz,
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jbn_applications_created ON jbn_applications (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jbn_applications_company ON jbn_applications (company_id) WHERE company_id IS NOT NULL;
```

### C144-DML-1 · 공개 유료 요금제마다 JBN 판 한 줄 + 그 달 월 크레딧 고정값 복사(설계서 §2-2) · 한 트랜잭션 · ★ 배포 뒤
- 카드: C144
- 단계: DML
- 선행: C144-DDL-1
- 의미 바꿈: 아니오(새 행만 · 기존 요금제 · 회사 · 고정값 무변)
- 기대: JBN 행 수 = C144-P0 ① 의 줄 수 · 월정액 = 원 요금제 × 0.7(105000 · 245000 · 700000 · 2100000 · 3850000) · 기능 칸 = 원 요금제와 같다 · 두 번 실행해도 그대로
- 확인: SELECT j.plan_code, j.plan_name, j.monthly_price, b.monthly_price AS base_price, j.ai_credits_per_month, j.is_active FROM plans j JOIN plans b ON b.id = j.base_plan_id WHERE j.partner_code = 'JBN' ORDER BY j.monthly_price;
- 결과: 1118 Harold 실행(psql 한 번 · here-document · ON_ERROR_STOP · 원장 블록 글자 그대로 · DDL-1 뒤) = BEGIN · SET · DO · INSERT 0 5 · DO · COMMIT · 확인 SELECT = JBN_STARTER 105000.00(원 150000.00 · 300) · JBN_BASIC 245000.00(350000.00 · 750) · JBN_PRO 700000.00(1000000.00 · 2400) · JBN_BUSINESS 2100000.00(3000000.00 · 7800) · JBN_ENTERPRISE 3850000.00(5500000.00 · 16500) · 전부 t · 이름 JBN 스타터 ~ JBN 엔터프라이즈 = 기대와 같음

> C144-RB-1(되돌리기 · 코드를 옛 판으로 내리기 **전에** 먼저 · 설계서 §7) = UPDATE plans SET is_active = false WHERE partner_code = 'JBN'; · 다시 올릴 때 true · JBN 판 회사의 청구 · 기능 판정은 행 id 로 읽어 무영향

```sql dml:C144-DML-1
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
  IF to_regclass('public.plan_month_credits') IS NOT NULL THEN
    LOCK TABLE plan_month_credits IN SHARE ROW EXCLUSIVE MODE;
  END IF;
END $$;
INSERT INTO plans
SELECT (jsonb_populate_record(NULL::plans, to_jsonb(b) || jsonb_build_object(
  'id', gen_random_uuid(), 'plan_code', 'JBN_' || b.plan_code, 'plan_name', 'JBN ' || b.plan_name,
  'monthly_price', round(b.monthly_price * 0.7), 'partner_code', 'JBN', 'base_plan_id', b.id, 'created_at', now()))).*
  FROM plans b
 WHERE b.partner_code IS NULL AND b.is_active AND b.monthly_price > 0
   AND NOT EXISTS (SELECT 1 FROM plans j WHERE j.partner_code = 'JBN' AND j.base_plan_id = b.id);
DO $$ BEGIN
  IF to_regclass('public.plan_month_credits') IS NOT NULL THEN
    INSERT INTO plan_month_credits (month, plan_code, credits)
    SELECT m.month, j.plan_code, m.credits
      FROM plans j JOIN plans b ON b.id = j.base_plan_id
      JOIN plan_month_credits m ON m.plan_code = b.plan_code
     WHERE j.partner_code = 'JBN'
    ON CONFLICT (month, plan_code) DO NOTHING;
  END IF;
END $$;
COMMIT;
```

### C144-S1 · 실측(공개 요금표 · JBN 페이지 · 탭 · 시험 회사)
- 카드: C144
- 단계: 사후
- 선행: C144-DML-1
- 기대: 설계서 §7 · ① /pricing 가격 다섯 그대로(JBN 0) ② hanjul.ai/jbn 가격 다섯(정가 줄 그음 · 70%) ③ 시험 신청 1건(도달 불가 번호 010-0000-xxxx) → 「JBN 회원」 탭 확인 전 1 → 회원 맞음 → 시험 회사 연결 → 고객사 상세에서 그 회사를 JBN 판으로 → 적용 중 → 원래 요금제로 되돌림 → 시험 신청 지우기
- 확인: 화면 + 서버 셸 한 줄 `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT status, company_id IS NOT NULL AS linked, count(*) FROM jbn_applications GROUP BY 1, 2;"`
- 결과: 1118 서버 실측(Harold 출력) = curl /api/plans 코드 8(FREE · TRIAL · STAFF · STARTER · BASIC · PRO · BUSINESS · ENTERPRISE · JBN_ 0) · curl /api/public/jbn/plans = success true · 다섯(정가 · JBN 가격 105000 ~ 3850000 · 크레딧) / 화면(Harold 「다섯 단계 다 확인했어 정상이야」) = ① /jbn 사진 · 요금 다섯 · 30% ② 시험 신청 1건(도달 불가 번호) 완료 화면 ③ 「JBN 회원」 탭 확인 전 1 → 회원 맞음 → 시험 회사 연결 ④ 고객사 상세 요금제 칸에 JBN 판 다섯(저장 안 함 = 운영 회사 청구 이력 0) ⑤ 시험 신청 지우기 · 「적용 중」 전환은 실 PG 시험으로 확인(운영에서 요금제 저장 생략)

### C144-H2 · 한줄로 배포(JBN 페이지 기능 구역 · 프론트만 · 백엔드 재시작 없음 · DDL 0 · ENV 0)
- 카드: C144
- 단계: 한줄로 배포
- 선행: C144-S1 · 구현 Codex approve(1118 기능 구역) · 커밋(Harold · 공유 문서는 이 카드 줄만)
- 기대: Harold 1118 「좋은 기능들 다 넣어야지 · 모션그래픽 예시 · AI 문안 생성 · 오퍼레이터 · 스팸함 위험 = 자사 기술 점검 · 고객사 목소리」 = /jbn 기능 구역 열 곳(components/jbn/JbnFeatures) · 서버 git pull = 이 커밋 하나 · 프론트 build:safe 만 · 백엔드 운영 코드 무변경(바뀐 백엔드 파일 = 시험 하나) = 백엔드 build · 재시작 없음
- 확인: 서버 HEAD · 프론트 build:safe 통과 · dist grep `x-jnote` 파일 1 이상(packages/frontend/dist/assets)
- 결과: 1118 Harold 실행 · 1차 = 서버 pull 이 push 보다 먼저 돌아 HEAD 8bfd3637 그대로 · x-jnote 0(옛 코드로 백엔드 · 프론트 build:safe + pm2 reload = 운영 코드 변화 0) → push 뒤 다시 실행 = 서버 HEAD 779d0670 · dist x-jnote 파일 2 · targetup-backend online(reload 두 번 · 백엔드 운영 코드 무변경) / 공개 페이지 대조(AI 브라우저 · hanjul.ai/jbn) = 기능 구역 열 곳 이름 그대로 · 전체 기능 한눈에 있음 · 가격 카드 다섯 · 「자체 개발한 점검 기술」 있음 · 「테스트폰」 0 · 검색 제외 meta · 가로 넘침 0

### C144-S2 · 실측(JBN 페이지 기능 구역)
- 카드: C144
- 단계: 사후
- 선행: C144-H2
- 기대: hanjul.ai/jbn 을 PC 와 휴대폰으로 열어 기능 구역 열 곳(AI 한줄로 · 우리 회사 목소리 · AI 오퍼레이터 · 스팸 점검 · 여정 · 마케팅 플래너 · 모바일 DM과 이메일 · 이미지 스튜디오 · 데이터 연결 · 성과 리포트)이 화면에 들어올 때 처음부터 움직이고 · 휴대폰 폭 가로 넘침 0 · 가격 다섯과 신청 폼 그대로
- 확인: 화면(Harold)
- 결과: 1118 Harold 휴대폰 카카오톡 안에서 hanjul.ai/jbn = 새 기능 구역 뜸(「떠」) · 단톡방 재안내 글 올림(Harold 작성)

### C145-P0 · 배포 앞 확인(읽기 전용 · user_sessions 칸 · 방문 표 없음)
- 카드: C145
- 단계: 사전
- 선행: 없음
- 기대: ① user_sessions 에 ended_reason 칸이 아직 없다 ② public_page_visits 표가 아직 없다(설계서 docs/2026-11-19-c145-public-session-visits-design.md §6)
- 확인: 서버 셸 한 줄(PG) `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT table_name, column_name FROM information_schema.columns WHERE (table_name = 'user_sessions' AND column_name = 'ended_reason') OR table_name = 'public_page_visits';"` · 0줄이 아니면 멈춘다
- 결과: 1119 Harold 서버 출력 = (0 rows) = 기대와 같음

### C145-H1 · 한줄로 배포(공개 페이지 세션 끊김 닫기 + 공개 페이지 방문 기록 · 백엔드 + 프론트 · DDL 2 = 배포 뒤 · ENV 0)
- 카드: C145
- 단계: 한줄로 배포
- 선행: C145-P0 · 설계 Codex 4R approve(1119) · 구현 Codex 3R approve(1119) · 커밋(Harold · 공유 문서(status/DEPLOY-LEDGER.md · status/STATUS-FEED.md · status/SCHEMA.md · docs/ROOT-LEDGER.md)는 이 카드 줄만 · 다른 세션의 미커밋 줄이 같은 파일에 있다)
- 기대: 설계서 §6 · DDL 전 새 코드 = 세션 끄기는 지금 SQL(원인 칸 없음) · 꺼진 세션 문구 = 「로그인이 끝났습니다. 다시 로그인해 주세요.」 · POST /api/public/visits/start = 503 DB_MIGRATION_PENDING(DDL 전 정상 · 화면은 무시)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep `endSessions` 파일 3 이상(utils/session-manager.js · middlewares/auth.js · routes/auth.js) · dist/utils/public-visits.js 있음 · 기동 로그 「[public-visits] 보관 기한 워커 시작」 · 재시작 뒤 에러 로그 새 종류 0
- 결과: 1119 Harold 실행 · 커밋 c92567dc(C144 기록) · 2cee9d79(C145 · 38파일) push · 서버 git pull → 백엔드 build:safe → 프론트 build:safe → pm2 reload targetup-backend(★적재 0건 확인 한 줄 없이 reload = 그 순간 적재 유무 미검증 · DDL 단계 첫 줄에서 지금 적재 단계 캠페인 확인) · 확인 출력 = HEAD 2cee9d79 · dist grep endSessions 3(middlewares/auth.js · routes/auth.js · utils/session-manager.js) · dist/utils/public-visits.js 16:35 · frontend dist/index.html 16:37 · online · restarts 19 · uptime 68s · unstable 0 · script path dist/app.js · POST /api/public/visits/start = 503 DB_MIGRATION_PENDING(DDL 전 정상) · 기동 16:37:11 「[jbn] 보관 기한 워커 시작」「[public-visits] 보관 기한 워커 시작」 · 에러 로그 재시작 뒤 = 16:38:12 [demo-data] 합성 안내 한 줄(전에도 있던 종류) = 새 종류 0 · 빌드 출력의 [verify-dist] 줄은 받지 못함(dist 실측으로 봄)

### C145-DDL-1 · user_sessions 끈 원인 칸(설계서 §2-4) · ★ 배포 뒤
- 카드: C145
- 단계: DDL
- 선행: C145-H1(새 코드는 부를 때마다 칸을 확인 = 칸을 더하는 순간 다음 끄기부터 원인을 쓴다)
- 의미 바꿈: 아니오(칸 추가만 · 옛 행 NULL = 원인 없음 문구 · CHECK 는 NOT VALID = 표를 훑지 않는다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'user_sessions' AND column_name = 'ended_reason'; SELECT conname FROM pg_constraint WHERE conname = 'user_sessions_ended_reason_check';
- 확인: 칸 한 줄(character varying) · 제약 한 줄
- 결과: 1119 Harold 실행(psql 한 번 · here-document · ON_ERROR_STOP · DDL-1 · DDL-2 블록 글자 그대로 · C145-H1 뒤) = 첫 줄 적재 단계 캠페인 (0 rows) · SET · ALTER TABLE · DO · 확인 = ended_reason character varying 한 줄 = 기대와 같음

> C145-RB-1(되돌리기 · **새 코드를 옛 판으로 내리고 재시작이 끝난 뒤에만** · 새 코드가 도는 동안 지우면 확인과 끄기 사이에 끄기가 실패한다 = 설계서 §2-4) = ALTER TABLE user_sessions DROP CONSTRAINT IF EXISTS user_sessions_ended_reason_check, DROP COLUMN IF EXISTS ended_reason; · 칸은 남겨도 옛 코드 무영향

```sql ddl:C145-DDL-1
SET lock_timeout = '3s';
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS ended_reason varchar(20);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_sessions_ended_reason_check') THEN
    ALTER TABLE user_sessions ADD CONSTRAINT user_sessions_ended_reason_check
      CHECK (ended_reason IS NULL OR ended_reason IN ('login_elsewhere', 'account_stopped', 'company_closed', 'logout', 'expired')) NOT VALID;
  END IF;
END $$;
```

### C145-DDL-2 · 공개 페이지 방문 기록 표(설계서 §3-1) · ★ 배포 뒤
- 카드: C145
- 단계: DDL
- 선행: C145-H1(DDL 전 새 코드 = 방문 주소 503 · 화면은 무시 · 관리자 방문 기록 = 503)
- 의미 바꿈: 아니오(새 표)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'public_page_visits' ORDER BY ordinal_position;
- 확인: 13칸(id ~ last_seen_at)
- 결과: 1119 Harold 실행(DDL-1 과 같은 psql 한 번) = SET · CREATE TABLE · CREATE INDEX · CREATE INDEX · 확인 = public_page_visits 13칸 = 기대와 같음

> C145-RB-2(되돌리기 · 새 코드를 내린 뒤에만) = DROP TABLE IF EXISTS public_page_visits;

```sql ddl:C145-DDL-2
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS public_page_visits (
  id uuid PRIMARY KEY,
  page varchar(40) NOT NULL,
  browser_key uuid NOT NULL,
  ip_address inet,
  user_agent text,
  referrer_host varchar(200),
  src varchar(60),
  login_id varchar(100),
  user_type varchar(20),
  application_id uuid,
  visible_seconds integer NOT NULL DEFAULT 0 CHECK (visible_seconds >= 0 AND visible_seconds <= 21600),
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_public_page_visits_page_started ON public_page_visits (page, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_public_page_visits_page_browser ON public_page_visits (page, browser_key);
```

### C145-S1 · 실측(공개 페이지 끊김 · 방문 기록)
- 카드: C145
- 단계: 사후
- 선행: C145-DDL-1 · C145-DDL-2
- 기대: 설계서 §5 시트 1 · 2 전 항목 「맞음」 · 서버 = 꺼진 세션에 원인이 적힘 · 방문 행이 생김
- 확인: 화면(Harold 또는 직원 · 시트 1 · 2) · 서버 셸 한 줄 둘 ① `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT ended_reason, count(*) FROM user_sessions WHERE is_active = false AND last_activity_at > now() - interval '1 day' GROUP BY 1 ORDER BY 2 DESC;"` ② `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT page, count(*), count(application_id), round(avg(visible_seconds)) FROM public_page_visits GROUP BY 1;"`
- 결과: 1119 Harold 서버 확인 = ① 끝난 세션 원인 = 빈칸 96(DDL 전에 끈 행) · login_elsewhere 1(DDL 뒤 새 로그인 회전이 원인을 적음) ② public_page_visits jbn 1건 · 신청 0 · 머문 시간 2초 · nginx = 16:44:10 115.138.27.202 GET /api/public/jbn/plans 200 · POST visits/start 204 · 16:44:12 visits/beat 204 뒤 그 페이지 신호 0(2초 = 보이던 시간 그대로) / 남은 = 설계서 §5 시트 1(공개 페이지 끊김 · 원인 문구) · 시트 2(카카오톡 30초 · 신청 잇기 · 방문 기록 칸) 직원 실행

### C146-P0 · 배포 앞 확인(읽기 전용 · 켜진 자동마케팅 · 저장 세그먼트의 조건 칸 × 기준 분포 = 설계서 §6 M4)
- 카드: C146
- 단계: 사전
- 선행: 없음
- 기대: 칸마다 기준이 표 안(기본 칸 = eq · in / 나이 · 숫자 = eq · gte · lte · between / 표준 날짜 = date_gte · date_lte · gte · lte · between · days_within · days_passed · birth_month(생일) / 회사 칸 = eq · in · contains · gte · lte · between · date_gte · date_lte · days_within · days_passed / 글자 칸 = 모두) · 표 밖 줄이 있으면 그 행은 배포 뒤 0명(차단) = 담당자 안내 대상(설계서 §3)
- 확인: 서버 셸 한 줄(PG) `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT 'automarketing' AS src, c->>'field' AS field, c->>'operator' AS op, count(*) FROM continuous_operators o, jsonb_array_elements(CASE WHEN jsonb_typeof(o.audience_filters->'conditions') = 'array' THEN o.audience_filters->'conditions' ELSE '[]'::jsonb END) c WHERE o.status = 'active' GROUP BY 1, 2, 3 UNION ALL SELECT 'segment', e.key, e.value->>'operator', count(*) FROM saved_segments s, jsonb_each(CASE WHEN jsonb_typeof(s.filter_jsonb) = 'object' THEN s.filter_jsonb ELSE '{}'::jsonb END) e GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC;"`
- 결과: 1120 Harold 서버 출력 4줄 = 자동마케팅(mixed) gender eq 1 · age between 1 / 세그먼트(structured) points gte 2 · grade eq 2 = 칸 · 기준 모두 변환기 표 안(표 밖 기준 0 · 모르는 칸 0) · 값(빈 값 · 틀린 값)은 아래 C146-P0b 로 확인
- 값 확인(C146-P0b): `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT 'automarketing' AS src, o.id::text AS id, o.audience_filters->'conditions' AS cond FROM continuous_operators o WHERE o.status = 'active' AND jsonb_typeof(o.audience_filters->'conditions') = 'array' UNION ALL SELECT 'segment', s.id::text, s.filter_jsonb FROM saved_segments s WHERE jsonb_typeof(s.filter_jsonb) = 'object' AND s.filter_jsonb <> '{}'::jsonb;"` · 결과: 1120 Harold 서버 출력 3행 = 자동마케팅 63a913de(age between [30, 49] · gender eq F) · 세그먼트 e40f2059(grade eq VIP · points gte 10000) · f3ceb383(grade eq 골든 · points gte 1000) = 값 모두 정상(빈 값 · 틀린 값 0) → **판정 CT 에 걸리는 행 0 · 배포 뒤 멈추는 회차 0 · 담당자 안내 대상 0** · C146-P0 닫힘

### C146-H1 · 한줄로 배포(그룹웨어 오류접수 넷 + AI 한줄로 접수 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C146
- 단계: 한줄로 배포
- 선행: C146-P0 · 설계 Codex 7R approve(1120) · 구현 Codex 7R approve(1120) · 커밋(Harold · 공유 문서(status/DEPLOY-LEDGER.md · status/STATUS-FEED.md · status/BUGS.md · docs/ROOT-LEDGER.md)는 이 카드 줄만 · 다른 세션의 미커밋 줄이 같은 파일에 있다)
- 기대: 설계서 §0(미가입 · 직접발송만 쓰는 회사 = 직접 타겟 날짜 칸에 토글 하나 · 기본 = 지금 그대로) · 발송 핵심 다섯 파일 무수정
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep `filterConditionIssues` 파일 7(routes/auto-campaigns.js · services/ai-line.js · utils/ai-segment-generator.js · utils/audience-condition.js · utils/auto-campaign-worker.js · utils/customer-filter.js · utils/saved-segments.js) · dist/utils/ai-sms-layout.js · dist/utils/audience-condition.js 있음
- 결과: 1120 Harold 「배포까지 완료」 · 커밋 092c4c57(50파일 · 공유 문서 넷 = C146 줄만 scratch/c146/docs.patch) push · 서버 단계 출력은 이 세션에서 받지 않음

### C146-S1 · 실측(직원 시트)
- 카드: C146
- 단계: 사후
- 선행: C146-H1
- 기대: 설계서 §5 시트 1 ~ 5 전 항목 「맞음」(시트 4 의 3 = 회신만)
- 확인: 화면(직원 · 시트 1 ~ 5)
- 결과: (대기)

### C147-P0 · 배포 앞 확인(읽기 전용 · 62 충전 원장 줄 수 = 일꾼이 30초마다 읽는 양 · 설계서 §7)
- 카드: C147
- 단계: 사전
- 선행: 없음
- 기대: 수천 줄 이하(수십만 줄이면 멈추고 설계서 §7 을 다시 본다)
- 확인: .62 서버 셸 한 줄 `docker exec -it pay-ingest-db mysql -uroot -p sales -e "SELECT COUNT(*) AS n, SUM(RsApplyFlag <> 'Y') AS waiting FROM RSRM_FillAmtHist;"`
- 결과: 1120 Harold 서버 출력 n = 7,108 · waiting(반영 대기) = 1 = 기대와 같음(수천 줄) · 반영 대기 1줄이 남는 동안 그 발송ID 충전 줄은 모두 빈 칸(설계서 §7) = S1 에서 시험 발송ID 와 같은지 본다

### C147-H1 · 한줄로 배포(충전 내역 반영 뒤 잔액 · 백엔드 + 프론트 · DDL 1 = 배포 뒤 · ENV 0)
- 카드: C147
- 단계: 한줄로 배포
- 선행: C147-P0 · 설계 Codex 11R approve(1120) · 구현 Codex 5R approve(1120) · 커밋(Harold · 공유 문서는 이 카드 줄만)
- 기대: 설계서 §6 · DDL 전 새 코드 = 일꾼 「표 없음(DDL 전) — 건너뜀」 한 번 · 충전 내역 화면 = 지금 그대로(잔액 글 없음)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist/utils/agent-fill-balance.js 있음 · 기동 로그 「[agent-fill-balance] 기동 (30초 주기)」 · 재시작 뒤 에러 로그 새 종류 0
- 결과: 1120 Harold 실행 · 커밋 b819fbed(13파일 · 공유 문서 넷 = C147 줄 + C146 해시 · C146-H1 결과만 scratch/c147/docs.patch) push · 서버 git pull → 백엔드 build:safe → 프론트 build:safe → pm2 reload targetup-backend(★적재 0건 확인 한 줄 없이 reload = 그 순간 적재 유무 미검증) · 확인 출력 = HEAD b819fbed · dist/utils/agent-fill-balance.js 18:42 · targetup-backend online(↺ 21) · 18:44:27 「[agent-fill-balance] 기동 (30초 주기)」 · 18:44:57 「표 없음(DDL 전) — 건너뜀」 · 에러 로그 재시작 뒤 = 18:45:28 [demo-data] 합성 안내 한 줄(전에도 있던 종류) = 새 종류 0 · 빌드 출력의 [verify-dist] 줄은 받지 못함(dist 실측으로 봄)

### C147-DDL-1 · 반영 뒤 잔액 기록 표(설계서 §2 P1) · ★ 배포 뒤
- 카드: C147
- 단계: DDL
- 선행: C147-H1(새 코드는 표가 없으면 조용히 건너뛴다 = 표를 만드는 순간 다음 회차부터 기록)
- 의미 바꿈: 아니오(새 표)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'agent_fill_balance_marks' ORDER BY ordinal_position;
- 확인: 12칸(seq_no ~ created_at)
- 결과: 1120 Harold 실행(psql 한 번 · here-document · ON_ERROR_STOP · 블록 글자 그대로 + 확인 SELECT · C147-H1 뒤) = SET · CREATE TABLE · CREATE INDEX · 확인 = agent_fill_balance_marks 12칸(seq_no ~ created_at) = 기대와 같음

> C147-RB-1(되돌리기 · 새 코드를 내린 뒤에만) = DROP TABLE IF EXISTS agent_fill_balance_marks;

```sql ddl:C147-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS agent_fill_balance_marks (
  seq_no integer NOT NULL,
  agent_send_id text NOT NULL,
  fill_amount numeric(18, 3) NOT NULL,
  state varchar(12) NOT NULL CHECK (state IN ('pending', 'applied', 'captured', 'skipped')),
  pending_seen_at timestamptz,
  last_pending_at timestamptz,
  balance_before numeric(18, 3),
  applied_seen_at timestamptz,
  balance_after numeric(18, 3),
  skip_reason varchar(16) CHECK (skip_reason IS NULL OR skip_reason IN ('missed', 'gap', 'multi', 'no_evidence', 'gone')),
  captured_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seq_no, agent_send_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_fill_balance_marks_open ON agent_fill_balance_marks (state) WHERE state IN ('pending', 'applied');
```

### C147-S1 · 실측(반영 뒤 잔액 · DDL 뒤 30분 지나서)
- 카드: C147
- 단계: 사후
- 선행: C147-DDL-1 · 재시작 · DDL 뒤 30분(연속 관측 30분 · 첫 회차에 본 반영 줄이 이웃으로 30분 남는다 = 그 전 충전은 빈 칸이 맞다)
- 기대: 설계서 §5 시트 1 · 2 · 3 전 항목 「맞음」 · 서버 = 그 충전 줄 captured 한 줄
- 확인: 화면(직원 · 시트) · 서버 셸 한 줄(PG) `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT state, skip_reason, count(*), max(captured_at) FROM agent_fill_balance_marks GROUP BY 1, 2 ORDER BY 1, 2;"`
- 결과: 1120 18:52:57 첫 회차(표 생긴 뒤) = 원장 7,108줄 기록(skipped missed 7,097 · pending 11) · 「다시 이어짐」 · pending 11 = 62 RsApplyFlag NULL 10줄(SeqNo 8 ~ 1120 · 2017 ~ 2021 · 발송ID 8개 = 회사 연결 0 = 화면 영향 0) + N 1줄(SeqNo 7090 · V0006 테스트주식회사 · 5,000 · 09-24 · 65 게이트웨이 충전 반영 줄 0 = V 발송ID 충전은 지금 반영하는 쪽 없음) → V0006 충전 줄은 반영되지 않아 잔액 빈 칸(설계서 §7) · **S1 = 새 시험 충전 대신 중계가 반영하는 발송ID 의 실제 다음 충전(담당자 처리분)이 19:23(S + 30분) 뒤 반영되면 서버에서 captured 줄 + 그 회사 화면** · 19:02 Harold 서버 출력 = 새 충전 줄 0 · 반영 대기 11줄 last_pending_at 10:01:57 UTC(19:01:57 · 30초 회차 갱신 = 일꾼 동작) · captured 0(새 충전 없음 = 맞음) · 대기(실제 다음 충전 반영 뒤 같은 명령)

### C148-H1 · 한줄로 배포(그룹웨어 접수 세 건 · 백엔드 + 프론트 · ENV 0)
- 카드: C148
- 단계: 한줄로 배포
- 선행: 설계 Codex approve(1120 · 4R) · 구현 Codex approve(1120 · 3R) · 커밋(Harold)
- 기대: 설계서 docs/2026-11-20-c148-staff-tickets-three-design.md §1 ~ §3 · 로그인 본인인증 코드 무수정 · 발송 핵심 다섯 파일 무수정
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep `operatorFinalSpamResult` · `SPELL_LOCATION_RULES` · `sender-owner-verify`
- 결과: 1120 Harold 실행 · 커밋 e8da2da0(30파일 · 공유 문서 넷 = C148 줄 + C147 배포 기록만 scratch/c148/docs.patch) push · 서버 pull · 백엔드 · 프론트 build:safe · pm2 reload(적재 0건 확인 없이 = 그 순간 적재 유무 미검증) · 확인 출력 = HEAD e8da2da0 · dist continuous-operator.js operatorFinalSpamResult 1 · dist/utils/sender-owner-verify.js 22:46 · targetup-backend online ↺22 · 99s

### C148-DDL-1 · 발신번호 명의 확인 표 + 신청 칸(설계서 §3-3) · ★ 배포 뒤
- 카드: C148
- 단계: DDL
- 선행: C148-H1(DDL 전 = 기타명의 무선 신청 · 명의 본인인증만 503 DB_MIGRATION_PENDING · 그 밖 신청 · 승인 · 목록 그대로)
- 의미 바꿈: 아니오(새 표 + 빈 칸)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, column_name FROM information_schema.columns WHERE table_name = 'sender_owner_verifications' OR (table_name = 'sender_registrations' AND column_name = 'owner_verification_id') ORDER BY table_name, ordinal_position;
- 확인: sender_owner_verifications 12칸(id ~ verified_at) · sender_registrations.owner_verification_id 1칸
- 결과: 1120 Harold 실행(psql 한 번 · here-document · ON_ERROR_STOP · 블록 글자 그대로 + 확인 SELECT · C148-H1 뒤) = SET · CREATE TABLE · CREATE INDEX · ALTER TABLE · CREATE INDEX · 확인 = sender_owner_verifications 12칸 + sender_registrations.owner_verification_id = 13줄 = 기대와 같음

> C148-RB-1(되돌리기 · 새 코드를 내린 뒤에만) = DROP INDEX IF EXISTS ux_sender_registrations_owner_verification; ALTER TABLE sender_registrations DROP COLUMN IF EXISTS owner_verification_id; DROP TABLE IF EXISTS sender_owner_verifications;

```sql ddl:C148-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS sender_owner_verifications (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  user_id uuid NOT NULL,
  status varchar(12) NOT NULL CHECK (status IN ('pending', 'verified', 'superseded')),
  provider varchar(20) NOT NULL,
  verified_name varchar(100),
  verified_phone varchar(20),
  dup_key_hash varchar(64),
  provider_tx_id varchar(120),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_sender_owner_verifications_user_pending ON sender_owner_verifications (user_id) WHERE status = 'pending';
ALTER TABLE sender_registrations ADD COLUMN IF NOT EXISTS owner_verification_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS ux_sender_registrations_owner_verification ON sender_registrations (owner_verification_id) WHERE owner_verification_id IS NOT NULL;
```

### C148-H2 · 한줄로 배포 2차(설계서 §7 A · B · C · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C148
- 단계: 한줄로 배포
- 선행: C148-H1 · 설계 Codex §7 approve(3R) · 구현 Codex §7 approve · 커밋(Harold)
- 기대: 회복 일꾼이 안별 결과도 다시 읽은 값으로 씀(카드 칩) · 슈퍼관리자 신청 상세 서류 이름 다섯 · 사용량 상세 맞춤법 고친 판 문장 · 발송 핵심 다섯 파일 무수정
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep `refreshHeldResults` · `after_fix`
- 결과: 1121 Harold 실행 · 커밋 77e54a10(13파일 · 공유 문서 셋 = C148 §7 줄만 scratch/c148/docs3.patch) push · 서버 배포(Harold 「배포완료했다」) · 확인 출력 = HEAD 77e54a10 · dist continuous-operator.js refreshHeldResults 3 · dist precheck-usage.js after_fix 1 · 프론트 assets after_fix 파일 1 · targetup-backend online ↺24

### C148-DML-1 · 옛 첨부 이름 깨짐 고쳐 쓰기(설계서 §7 D · §7-1) · 한 트랜잭션(`psql -1` · 본문에 BEGIN · COMMIT 없음 = 시험 틀의 BEGIN · ROLLBACK 안에서도 그대로) · 배포와 무관
- 카드: C148
- 단계: DML
- 선행: 없음(코드 변경 0 · 10-19 뒤 새 업로드는 이미 정상 저장)
- 의미 바꿈: 아니오(이름 글자만 · 파일 · 경로 · storedName 무변)
- 기대: 1120 실측 깨진 이름 = 위임장 23 · 신청 서류 27(요소) · 에셋 31 → 고친 뒤 같은 실측 SELECT 의 broken = 0(다시 읽기 실패한 이름이 있으면 그 수만 남는다) · 백업 표 행 = 위임장 행 + 신청 행 + 에셋 행 · 두 번째 실행 = INSERT 0 · UPDATE 0
- 확인: SELECT src, count(*) FROM c148_filename_fix_backup GROUP BY src ORDER BY src; 와 설계서 §7 D 실측 SELECT(broken)
- 결과: 1121 Harold 실행(psql -1 -f - 글자 그대로) · INSERT 위임장 23 · 신청 21행 · 에셋 27 = UPDATE 23 · 21 · 27 · 백업 표 asset 27 · manager 23 · registration 21 · 다시 실측 broken = manager 0 · registration 0 · asset 4 · 남은 4 = 같은 이름 하나(「스크린샷 2026-09-16 100902-fit-fit.png」가 두 번 깨진 값 · 한 겹 풀어도 한글 아님 = 이 블록이 일부러 두는 꼴) → Harold 1121 「됐어 그건 이제 올라오는것만 제대로 올라오면되지」 = 4건 그대로 · DML-2 없음(새 업로드 = 10-19 복원 · 1120 실측 마지막 깨짐 = 10-19 이전)

> C148-RB-2(되돌리기) = UPDATE sender_managers m SET authorization_doc = b.old_value FROM c148_filename_fix_backup b WHERE b.src = 'manager' AND b.row_id = m.id; UPDATE sender_registrations r SET documents = b.old_value FROM c148_filename_fix_backup b WHERE b.src = 'registration' AND b.row_id = r.id; UPDATE cdp_assets a SET filename = b.old_value #>> '{}' FROM c148_filename_fix_backup b WHERE b.src = 'asset' AND b.row_id = a.id;

```sql dml:C148-DML-1
SET LOCAL lock_timeout = '3s';
CREATE OR REPLACE FUNCTION pg_temp.c148_fix_name(t text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text;
BEGIN
  IF t IS NULL OR NOT (t ~ '[\u0080-\u00ff]') OR t ~ '[^\u0001-\u00ff]' THEN RETURN t; END IF;
  r := convert_from(convert_to(t, 'LATIN1'), 'UTF8');
  IF r ~ '[\uac00-\ud7a3\u3131-\u318e\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff]' THEN RETURN r; END IF;
  RETURN t;
EXCEPTION WHEN others THEN RETURN t;
END $f$;
CREATE TABLE IF NOT EXISTS c148_filename_fix_backup (src text NOT NULL, row_id uuid NOT NULL, old_value jsonb, fixed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (src, row_id));
INSERT INTO c148_filename_fix_backup (src, row_id, old_value)
SELECT 'manager', id, authorization_doc FROM sender_managers
 WHERE pg_temp.c148_fix_name(authorization_doc->>'originalName') IS DISTINCT FROM authorization_doc->>'originalName'
ON CONFLICT (src, row_id) DO NOTHING;
INSERT INTO c148_filename_fix_backup (src, row_id, old_value)
SELECT 'registration', r.id, r.documents FROM sender_registrations r
 WHERE jsonb_typeof(r.documents) = 'array'
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(r.documents) e WHERE pg_temp.c148_fix_name(e->>'originalName') IS DISTINCT FROM e->>'originalName')
ON CONFLICT (src, row_id) DO NOTHING;
INSERT INTO c148_filename_fix_backup (src, row_id, old_value)
SELECT 'asset', id, to_jsonb(filename) FROM cdp_assets
 WHERE pg_temp.c148_fix_name(filename) IS DISTINCT FROM filename
ON CONFLICT (src, row_id) DO NOTHING;
UPDATE sender_managers
   SET authorization_doc = jsonb_set(authorization_doc, '{originalName}', to_jsonb(pg_temp.c148_fix_name(authorization_doc->>'originalName')))
 WHERE pg_temp.c148_fix_name(authorization_doc->>'originalName') IS DISTINCT FROM authorization_doc->>'originalName';
UPDATE sender_registrations r
   SET documents = (SELECT jsonb_agg(CASE WHEN pg_temp.c148_fix_name(x.e->>'originalName') IS DISTINCT FROM x.e->>'originalName'
                                          THEN jsonb_set(x.e, '{originalName}', to_jsonb(pg_temp.c148_fix_name(x.e->>'originalName')))
                                          ELSE x.e END ORDER BY x.o)
                      FROM jsonb_array_elements(r.documents) WITH ORDINALITY AS x(e, o))
 WHERE jsonb_typeof(r.documents) = 'array'
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(r.documents) e WHERE pg_temp.c148_fix_name(e->>'originalName') IS DISTINCT FROM e->>'originalName');
UPDATE cdp_assets SET filename = pg_temp.c148_fix_name(filename)
 WHERE pg_temp.c148_fix_name(filename) IS DISTINCT FROM filename;
```

### C148-S1 · 실측(직원 시트 · 설계서 §6)
- 카드: C148
- 단계: 사후
- 선행: C148-H1 · C148-DDL-1 · 재시작
- 기대: T1 = 다음 자동마케팅 회차에서 늦은 보고가 오면 원래 시각 발송 · T2 = 대행 접수 맞춤법 고치기 한 번 뒤 바로 승인 문자 · T3 = 기타명의 무선 본인인증 신청 · 명의자 3회선
- 확인: 직원 시트 · 서버 셸 한 줄(PG) `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT status, count(*), count(dup_key_hash) FROM sender_owner_verifications GROUP BY 1;"`
- 결과: (대기)

### C149-H1 · 한줄로 배포(고객 문구에서 스팸 검사 방식 낱말 지우기 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C149
- 단계: 한줄로 배포
- 선행: 구현 Codex 1R approve(1121) · 실 PG 전체 · 단위 전체 초록 · 커밋(Harold · 이 세션 파일 여덟만 = 카드 C149 「커밋 경로」)
- 기대: 자동마케팅 제안 카드 · 소개 페이지 한 줄 · 도움말 자동 스팸 검사 · 요금제 기능 안내 둘 · 여정 점검 「확인 중」 · 공개 매뉴얼에 「테스트폰 · 시험 폰 · 실제 휴대폰으로」 0 · 글자만 바뀜(발송 · 과금 · DB 무변경)
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -rlE "테스트폰|시험 폰|실제 휴대폰으로" backend/dist/content backend/dist/utils/journey-check.js frontend/dist/manual/index.html | wc -l` = 0
- 결과: 1121 Harold 실행 · 커밋 4a72664b(8파일) · push 3e7db87a..4a72664b(push 전 검사 통과) · 서버 HEAD 3e7db87a → git pull Fast-forward 8파일(이 커밋 하나만) · 백엔드 build:safe 16:21:44(「[verify-dist] 통과 — .js 912개 문법 · 두 판 3648개 파일 일치」 · app.js 66030 bytes) · 프론트 build:safe(lazy 청크 57건 실존 · 비literal 동적 import 0 · 빌드 성공) · 적재 0건 한 줄(loading=0) → pm2 reload targetup-backend ✓ · pm2 status = targetup-backend online ↺25(앞 배포 뒤 24 + 이번 1 · 373.8mb) · 확인 칸 grep = 0 · 재시작 직후 16:26:07 운영자 경보 「스팸 검사 판정이 굳은 뒤 수신 보고 … LGU 1건」 = 하루 측정이 재시작으로 한 번 더 돈 것(`spam-probe.ts` 의 `_measuredDay` 가 메모리에만 있다 · 이번 변경과 무관 · LGU 늦은 보고 실측은 따로)

### C150-H1 · 한줄로 배포(스팸 검사 통신사 늦은 전달 판정 + 재검사 대기 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C150
- 단계: 한줄로 배포
- 선행: 설계 Codex 3R approve · 구현 Codex approve · 실 PG 전체 · 단위 전체 초록 · 커밋(Harold · 이 세션 파일만 = 카드 C150 「커밋 경로」)
- 기대: 자동 검사 시간 초과 줄이 닫힌 뒤 10 ~ 30분에 닿으면 통과로 고쳐지고 운영 메일 0 · 자동 검사 확인 중 → 확인 문자가 닫힌 뒤 1분에 나감 · 대행 보류가 검사가 굳은 뒤 30초 안 다시 집힘 · 하루 측정 경보 = 그날 한 통 · 사람 검사 · 체험 · 고객 화면 = 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe(프론트 빌드 없음) · 적재 0건 한 줄 → 재시작 · online · S1 ~ S3 = 다음 자연 발생 때 서버 셸 한 줄씩(PG · 배포 시각을 넣어 실행)
- S1: `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SET statement_timeout='20s'; SELECT r.carrier, count(*) FILTER (WHERE r.first_result = 'timeout' AND r.result = 'pass' AND r.received_at - t.completed_at > INTERVAL '10 minutes') AS fixed_10_30, count(*) FILTER (WHERE r.late_report_at IS NOT NULL) AS late_stamped FROM spam_filter_test_results r JOIN spam_filter_tests t ON t.id = r.test_id WHERE t.created_at >= TIMESTAMPTZ '<배포 시각>+09' AND t.source IN ('auto_ai', 'auto_ai_free') GROUP BY 1 ORDER BY 1;"`
- S2: `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SET statement_timeout='20s'; SELECT to_char(h.created_at AT TIME ZONE 'Asia/Seoul','MM-DD HH24:MI:SS') AS hold_kst, h.payload->>'verdict' AS verdict, (SELECT n.kind FROM agency_send_events n WHERE n.request_id = h.request_id AND n.created_at > h.created_at ORDER BY n.created_at LIMIT 1) AS next_kind, (SELECT round(extract(epoch FROM (n.created_at - h.created_at))) FROM agency_send_events n WHERE n.request_id = h.request_id AND n.created_at > h.created_at ORDER BY n.created_at LIMIT 1) AS gap_s FROM agency_send_events h WHERE h.kind = 'spam_check_hold' AND h.created_at >= TIMESTAMPTZ '<배포 시각>+09' ORDER BY h.created_at;"`
- S3: `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT dedup_key, to_char(last_sent_at AT TIME ZONE 'Asia/Seoul','MM-DD HH24:MI:SS') AS sent_kst FROM system_alert_state WHERE dedup_key LIKE 'spam-verdict-after-decided%' ORDER BY last_sent_at DESC LIMIT 5;"`
- 결과: 1121 Harold 실행 · 커밋 adb43a01(13파일) · push 4a72664b..adb43a01 · 서버 git pull Fast-forward 13파일(이 커밋 하나만) · 백엔드 build:safe 19:30:37(「[verify-dist] 통과 — .js 912개 문법 · 두 판 3648개 파일 일치」 · app.js 66030 bytes) · pm2 reload targetup-backend ✓(적재 0건 한 줄 출력 없이 reload) · pm2 status = targetup-backend online ↺26(앞 25 + 이번 1 · 351.7mb) · 시작 로그 19:31:18 「[agency-send][worker] 시작 (5분 주기 · 보류 감시 30초)」(앞 판 16:25:37 = 「5분 주기」) · S1 ~ S3 = 다음 자연 발생 때

### C150-H2 · 한줄로 배포(하루 측정 경보 창 = 날짜 · C149 빈틈 「검사폰 · 검사 단말」 고객 문구 일곱 줄 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C150
- 단계: 한줄로 배포
- 선행: C150-H1 · 구현 Codex approve · 실 PG 전체 · 단위 전체 초록 · 커밋(Harold · 이 세션 파일만 = 카드 C150 「2차 커밋 경로」)
- 기대: 재시작 · 늦은 시작에도 하루 측정 경보 = 그날 창([전날 09시, 그날 09시)) 한 통 · 1121 은 키 spam-verdict-after-decided:20261121 이 19:31 에 기록돼 오늘 더 안 감 · 고객 화면 · 안내 글 · 결과표 이름에 「검사폰 · 검사 단말」 0(글자만 · 판정 · 발송 · 과금 무변경)
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -hoE "검사폰 확인 불가|검사폰 확인이 늦어|도착 확인 불가|도착 확인이 늦어" backend/dist/utils/sms-result-map.js backend/dist/utils/journey-pretest-validator.js | sort | uniq -c` = 「도착 확인 불가」 1 · 「도착 확인이 늦어」 1 · 검사폰 0(빌드본에 주석이 남아 낱말 전체 검색은 주석을 센다 · 프론트 번들은 글자가 바뀌어 검색 판정 안 함 = 소스 계약 R11 이 근거 · C136 선례)
- 결과: 1121 Harold 실행(C151-H1 과 한 창) · push adb43a01..72894edb(pre-push 시험 통과) · 서버 HEAD 72894edb(2026-11-21 21:31:18 커밋) · 백엔드 dist/app.js 21:49:37(66030 bytes) · 프론트 dist/index.html 21:51:22 · pm2 targetup-backend created at 21:51:23 KST · online · restarts 27(C150-H1 26 + 1) · unstable 0 · 확인 시점 uptime 60m · 확인 grep = 「도착 확인 불가」 1 · 「도착 확인이 늦어」 1 · 검사폰 0 · 빌드 출력([verify-dist] 줄) · 재시작 방법(적재 0건 한 줄 여부) = 이 원장에 출력 없음(Harold 「내가 배포를 했을수도」 · 확인 명령으로 사후 대조)

### C151-H1 · 한줄로 배포(한 줄로 묻기 · 새 화면 /ai-ask · 주소 /api/ai-line/ask/* 다섯 · 백엔드 + 프론트 · DDL 0 · ENV 0 · C150-H2 와 같은 빌드 한 번)
- 카드: C151
- 단계: 한줄로 배포
- 선행: 구현 Codex approve · 실 PG 전체 · 단위 전체 초록 · C150 2차와 한 커밋(Harold) · push
- 기대: AI 한줄로 위 탭 셋째 「한 줄로 묻기」 · /ai-ask 처음 화면 · 1단계 묶음 숫자 = 그 회사 고객 · 미가입 회사 = 요금제 안내(서버 403) · AI 한줄로 · 직접발송 동작 무변경
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "ask/compose" backend/dist/routes/ai-line.js && ls frontend/dist/assets | grep -c "^AiAskPage"` = 둘 다 1 이상
- S1: 시험 계정으로 설계서 §6 직원 지시문 1 ~ 8 (문안 2크레딧 · 검사 문자 요금 · 발송은 하지 않음)
- 결과: 1121 Harold 실행(C150-H2 와 같은 창 · 같은 빌드 · 같은 재시작) · 서버 HEAD 72894edb · pm2 created at 21:51:23 KST · online · restarts 27 · unstable 0 · 확인 grep = backend/dist/routes/ai-line.js 「ask/compose」 2 · frontend/dist/assets 「AiAskPage」 청크 1 → 서버 단계 통과 · 남은 = S1(화면 · 직원 지시문 1 ~ 8)

### C152-H1 · 한줄로 배포(스냅 대조 버전업 2차 = 대시보드 넷째 카드 · 질문에 답하기 · 묶음별 평균 구매액 · 같이 산 상품 · 유입 경로 · 효과 증명 첫 줄 · 통신사 띠 내 값 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C152
- 단계: 한줄로 배포
- 선행: 설계 Codex 6R approve · 구현 Codex approve · 실 PG 전체 · 단위 전체 초록 · 커밋(Harold · 이 세션 파일만 = 카드 C152 「커밋 경로」) · push
- 기대: 대시보드 맨 위 카드 넷(둘째 = 「한 줄로 묻기」 · 미가입 회사도 보이고 누르면 그 기능 안내 창) · /ai-ask 에서 질문을 적으면 확인 줄 → 답 화면(5크레딧 · 같은 요청은 한 번만 걷음) · 1단계 묶음 줄에 1인 평균 구매액 · 성과리포트 = 숫자 카드 바로 아래 효과 증명 카드 · 상품 구역에 같이 산 상품 탭(상품 반응이 열린 회사) · 유입 경로 카드(방문이나 주문이 있는 회사) · 분류코드로 나뉜 담당자의 /ai-explain = 403 · 직접발송 · 예약 · 차감 · 큐 무변경
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "ask/answer" backend/dist/routes/ai-line.js && grep -c "inflow-channels" backend/dist/routes/ai.js && grep -c "/pairs" backend/dist/routes/product-insight.js && ls backend/dist/services | grep -c "^ask-answer.js" && ls frontend/dist/assets | grep -c "^AiAskPage"` = 다섯 다 1 이상
- S1: 시험 계정으로 설계서 §6 직원 지시문 1 ~ 9 (답 받기 5크레딧 · 발송은 하지 않음)
- 결과: 1122 Harold 실행(pull · 백엔드 build:safe · 프론트 build:safe · pm2 reload = 조건 줄 없이 실행) · 서버 HEAD 33cd446b(2026-11-22 03:17:39 +0900) · 확인 출력 03:26 이전 · 확인 grep = ai-line.js 「ask/answer」 2 · ai.js 「inflow-channels」 3 · product-insight.js 「/pairs」 2 · dist/services 「ask-answer.js」 2 · frontend/dist/assets 「AiAskPage」 청크 1 · targetup-backend online · restarts 27 → 28 · 재시작 뒤 적재 단계(preparing · queued · processing) 캠페인 0 → 서버 단계 통과 · 남은 = S1(화면 · 직원 지시문 1 ~ 9) · ★ 2차(1122 Harold 실행 · 뒤로 단추 = 대시보드 · 2dfc5f35 커밋 03:45:43) = 서버 HEAD 2dfc5f35 · backend dist/app.js 04:13:45 · frontend dist/index.html 04:15:31 · 프론트 build:safe 「빌드 성공 + atomic swap 완료」 · pm2 reload(조건 줄 없이) · online · restarts 28 → 29 · 재시작 뒤 적재 단계 캠페인 0 · 남은 = 화면에서 한 줄로 묻기 첫 화면 뒤로 → 대시보드

### C153-H1 · 한줄로 배포(한 줄로 묻기 3단계 재작성 = 내용 필수 · 혜택 · 오실 곳 · 종류 · 이 화면에서 발송 · 예약 · 도착 확인 늦은 보고 이어 읽기 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C153
- 단계: 한줄로 배포
- 선행: 설계 Codex 5R approve · 구현 Codex approve · 실 PG 전체 · 단위 전체 초록 · 커밋(Harold · 이 세션 파일만 = 카드 C153 「커밋 경로」) · push
- 기대: 한 줄로 묻기 2단계 「다음」에서 문안이 만들어지지 않는다(크레딧 0) · 3단계 = 알릴 내용 · 혜택 · 오실 곳 · 종류 폼 → 「문안 만들기」를 눌러야 생성 · 고른 종류마다 카드 · 4단계에서 지금 보내기 / 예약(직접발송 창으로 넘어가지 않는다) · 도착 확인 칩 = 늦는 통신사는 「도착 확인이 늦어요」였다가 도착하면 통과 · AI 한줄로 칩도 같은 글 · 직접발송 · 예약 · 차감 · 큐 무변경
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "LINE_REQUIRED" backend/dist/routes/ai-line.js && grep -c "ask/sent" backend/dist/routes/ai-line.js && grep -c "reusableLineSpamTest" backend/dist/services/ai-line-spam.js && grep -c "askGroupLine" backend/dist/utils/ask-segments.js` = 앞 셋 1 이상 · 넷째 0
- S1: 시험 계정으로 설계서 §6 직원 지시문 1 ~ 10 (문안 한 안 2크레딧 · 검사 문자 요금 · 9번 예약은 확인 뒤 취소 · 10번 지금 보내기는 합성 번호 회사에서만)
- 결과: 1122 Harold 실행(pull · 백엔드 build:safe · 프론트 build:safe · pm2 reload = 조건 줄 없이 실행) · 서버 HEAD 50656ca2(2026-11-22 07:19:00 +0900) · backend dist/app.js 07:27:11 · frontend dist/index.html 07:29:00 · 확인 grep = ai-line.js 「LINE_REQUIRED」 1 · 「ask/sent」 2 · ai-line-spam.js 「reusableLineSpamTest」 3 · ask-segments.js 「askGroupLine」 0 · targetup-backend online · restarts 29 → 30 · 재시작 뒤 적재 단계(preparing · queued · processing) 캠페인 0 → 서버 단계 통과 · ★ 프론트 = index.html 시각(빌드 성공 뒤에만 바뀐다 = safe-build 의 dist-new → 스왑)으로 확인 · 이 세션이 확인 줄에 덧붙인 프론트 dist 글자 grep 「ask/sent/」 = 0 은 판정 근거가 아니다(운영 빌드의 난독화 stringArray base64 · 확률 0.5 · LESSONS_DEPLOY 「프론트 배포 확인」 0914 · 1001 의 재발) · ★ 프론트 화면 확인 = 1122 Harold 캡처(3단계 「무엇을 알릴까요?」 폼 = 알릴 내용 · 혜택 칸 + 「혜택 없이」 · 오실 곳 칩 셋 · 종류 칩 「우리 문자처럼 · 혜택 먼저 · 짧게」 · 「문안 만들기 2크레딧」 잠긴 모양 + 「알릴 내용을 5자 이상 적어 주세요」 · 오른쪽 「만들기 전에는 크레딧이 들지 않아요」) = 지시문 1번의 화면 · 2번 · 남은 = S1(1번의 크레딧 수치 · 직원 지시문 3 ~ 10)

### C154-DDL-1 · 발송 원장 굴리기 표 다섯(설계서 docs/2026-11-22-c154-send-ledger-rollup-design.md §2 S1 · S3 · S4 · S5) · ★ 배포 앞
- 카드: C154
- 단계: DDL
- 선행: 없음(새 표 · 새 코드는 표가 없으면 로그 한 줄 뒤 쉰다)
- 의미 바꿈: 아니오(새 표 다섯)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, count(*) FROM information_schema.columns WHERE table_name IN ('campaign_send_rollup', 'campaign_carrier_results', 'campaign_recipient_cells', 'campaign_cell_results', 'campaign_purchase_claims') GROUP BY 1 ORDER BY 1;
- 확인: campaign_carrier_results 6칸 · campaign_cell_results 9칸 · campaign_purchase_claims 5칸 · campaign_recipient_cells 6칸 · campaign_send_rollup 23칸
- 결과: 1122 Harold 실행(커밋 80ecc433 뒤 · push 앞 · 서버 셸 heredoc · ON_ERROR_STOP) · SET · CREATE TABLE 5 · CREATE INDEX 6 · information_schema 실측 = campaign_carrier_results 6 · campaign_cell_results 9 · campaign_purchase_claims 5 · campaign_recipient_cells 6 · campaign_send_rollup 23(기대와 같음)

> C154-RB-1(되돌리기 · 새 코드를 내린 뒤에만) = DROP TABLE IF EXISTS campaign_purchase_claims, campaign_cell_results, campaign_recipient_cells, campaign_carrier_results, campaign_send_rollup;

```sql ddl:C154-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS campaign_send_rollup (
  campaign_id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  sent_at timestamptz NOT NULL,
  sent_day date NOT NULL,
  message_type varchar(10),
  unit_cost numeric(12, 2),
  success integer NOT NULL DEFAULT 0,
  fail integer NOT NULL DEFAULT 0,
  pending integer NOT NULL DEFAULT 0,
  unknown_fail integer NOT NULL DEFAULT 0,
  matched integer NOT NULL DEFAULT 0,
  unmatched integer NOT NULL DEFAULT 0,
  cells_state varchar(8) NOT NULL CHECK (cells_state IN ('pending', 'none', 'open', 'closed', 'skipped')),
  seen_success integer,
  seen_fail integer,
  tried_success integer,
  tried_fail integer,
  drift integer NOT NULL DEFAULT 0,
  tries integer NOT NULL DEFAULT 0,
  next_try_at timestamptz,
  rolled_at timestamptz,
  tried_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_campaign_send_rollup_company_order ON campaign_send_rollup (company_id, sent_at, campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_send_rollup_retry ON campaign_send_rollup (next_try_at) WHERE drift <> 0;
CREATE TABLE IF NOT EXISTS campaign_carrier_results (
  campaign_id uuid NOT NULL,
  company_id uuid NOT NULL,
  carrier varchar(12) NOT NULL CHECK (carrier IN ('SKT', 'SKT_MVNO', 'KT', 'KT_MVNO', 'LGU', 'LGU_MVNO', 'etc', 'unknown')),
  success integer NOT NULL DEFAULT 0,
  fail integer NOT NULL DEFAULT 0,
  sent_day date NOT NULL,
  PRIMARY KEY (campaign_id, carrier)
);
CREATE INDEX IF NOT EXISTS idx_campaign_carrier_results_company_day ON campaign_carrier_results (company_id, sent_day);
CREATE TABLE IF NOT EXISTS campaign_recipient_cells (
  campaign_id uuid NOT NULL,
  company_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  cell varchar(8) NOT NULL,
  sends integer NOT NULL DEFAULT 1,
  sent_at timestamptz NOT NULL,
  PRIMARY KEY (campaign_id, customer_id)
);
CREATE INDEX IF NOT EXISTS idx_campaign_recipient_cells_customer ON campaign_recipient_cells (company_id, customer_id, sent_at, campaign_id);
CREATE TABLE IF NOT EXISTS campaign_cell_results (
  campaign_id uuid NOT NULL,
  company_id uuid NOT NULL,
  cell varchar(8) NOT NULL,
  sent_day date NOT NULL,
  recipients integer NOT NULL DEFAULT 0,
  sends integer NOT NULL DEFAULT 0,
  buyers integer NOT NULL DEFAULT 0,
  revenue numeric(16, 2) NOT NULL DEFAULT 0,
  cost numeric(16, 2) NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, cell)
);
CREATE INDEX IF NOT EXISTS idx_campaign_cell_results_company_day ON campaign_cell_results (company_id, sent_day);
CREATE TABLE IF NOT EXISTS campaign_purchase_claims (
  company_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  kst_day date NOT NULL,
  campaign_id uuid NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, customer_id, kst_day)
);
CREATE INDEX IF NOT EXISTS idx_campaign_purchase_claims_day ON campaign_purchase_claims (kst_day);
```

### C154-H1 · 한줄로 배포(발송 원장 굴리기 = 통신사별 발송 성공률 + 고객 묶음별 성과 · 백엔드 + 프론트 · DDL 1 = C154-DDL-1 배포 앞 · V3_STAGE_ROLLUP 비운 채 · C155 ~ C157 과 같은 빌드 한 번)
- 카드: C154
- 단계: 한줄로 배포
- 선행: 설계 Codex 4R approve · 구현 Codex approve · 실 PG 전체 · 단위 전체 초록 · 변이 23건 전부 잡힘 · 커밋(Harold · 이 세션 파일만) · push · C154-DDL-1
- 기대: 설계서 docs/2026-11-22-c154-send-ledger-rollup-design.md · V3_STAGE_ROLLUP 이 비어 있는 동안 바뀌는 것 = 0(일꾼 = 10분마다 PG 조회 몇 개 · MySQL 낱행 읽기 0 · 성과 화면 「고객 묶음별 성과」 카드 · 통신사별 발송 성공률 띠 · 한 줄로 묻기 묶음 줄의 「문자 1원당 매출」 = 그리지 않음 · 주소 /api/ai-line/ask/group-performance = live:false · 업종 평균 응답에 새 칸 없음) · 발송 · 과금 · 결과 동기화 경로 변화 0(읽기만)
- 확인: 서버 HEAD · 백엔드 build:safe([verify-dist] 통과) · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "startSendLedgerRollupWorker" backend/dist/app.js && grep -c "group-performance" backend/dist/routes/ai-line.js && ls frontend/dist/assets | grep -c "^AiAskPage" && stat -c %y frontend/dist/index.html` · 기동 로그 「[send-ledger-rollup] 워커 시작」 한 줄 · 재시작 뒤 에러 로그에 새 종류 0(프론트 dist 안의 글자는 grep 하지 않는다 = 난독화)
- 결과: 1122 Harold 실행 · 커밋 80ecc433(68파일 · C154 ~ C158 한 커밋) · push(push 전 검사 통과) · 서버 pull → 백엔드 build:safe(app.js 14:09:45) → 프론트 build:safe(index.html 14:11:30) → pm2 reload targetup-backend · HEAD 80ecc433 · online ↺31(가동 2분 뒤에도 31) · 재시작 뒤 에러 로그 새 종류 0(14:12:33 demo-data 한 줄 = 배포 때마다 나오던 줄) · 재시작 전 적재 0건 한 줄은 실행하지 않음 → 사후 확인 = 최근 3시간 캠페인 completed 32 · scheduled 10 · 적재 중 상태 0 · dist startSendLedgerRollupWorker 1 · group-performance 3 · AiAskPage 1 · 기동 로그 「[send-ledger-rollup] 워커 시작」 14:11:32 · DDL = C154-DDL-1 배포 앞 실행 끝 · V3_STAGE_ROLLUP 비움(닫힘)

### C154-M1 · 켜기 전 관문 — 여는 범위의 캠페인이 실제로 쓰는 큐 · 이력 표의 색인 · 실행 계획 · 한 쪽 읽는 시간(읽기 전용 · 스크립트 · 설계서 D2 · §7)
- 카드: C154
- 단계: 배포 뒤
- 선행: C154-H1(스크립트가 pull 된 뒤)
- 기대: 서버 packages/backend 에서 `npx ts-node scripts/c154-m1-queue-facts.ts <인비토 회사 id>`(C154-ENV-1 앞) · 전체를 열기 전에는 `npx ts-node scripts/c154-m1-queue-facts.ts all`(C154-ENV-2 앞). 범위의 회사에서 창 안 확정 캠페인 **전부**(표본 없음)가 낱행을 두는 표를 굴리기와 같은 함수로 모아(표의 합집합 · 읽는 꼴마다), 표마다 색인 → 캠페인 칸 색인이 있으면 **그 표에 줄이 가장 많은 캠페인**의 id 로 첫 쪽과 둘째 쪽의 EXPLAIN · 첫 쪽을 읽는 시간을 낸다(읽은 줄은 출력하지 않는다 · 번호 0 · 색인이 없는 표는 읽지 않고 FAIL). `all` 은 창 안 낱행 전체의 캠페인 칸 색인을 한 번 훑는다 → **발송이 한가한 시간에** 실행
- 확인: 마지막 줄 `M1 verdict pass` · `M1 verdict FAIL <표…>` 이면 그 표 줄(index-on-campaign no · type=ALL · 한 쪽 3초 초과 · error)을 보고하고 단계를 열지 않는다 · extra 에 filesort 가 보이면 그 줄도 같이 보고한다(한 쪽 비용이 캠페인 줄 수에 비례) · `largest` 가 100만을 넘으면 그 캠페인은 굴리지 않는다(실패 시도 = 설계 S1)
- 결과: (대기)

### C154-ENV-1 · 사내 회사에 굴리기 단계 열기(V3_STAGE_ROLLUP = 인비토 회사 id 하나)
- 카드: C154
- 단계: ENV
- 선행: C154-H1 · C154-M1(그 회사 id 로 실행 · verdict pass)
- 의미 바꿈: 예(그 회사의 결과가 확정된 문자 캠페인 35일 치 낱행을 10분마다 최대 20캠페인씩 MySQL 에서 읽어 PG 에 굴린다(회차 읽기 예산 40초 · 첫 캠페인만 한 건 상한 120초) = 읽기만 · 성과 화면에 통신사별 발송 성공률 띠 · 고객 묶음별 성과 카드 · 한 줄로 묻기 묶음 줄의 1원당 매출이 열린다(띠는 V3_STAGE_BENCHMARK 도 열린 회사에만) · 비우면 낱행 읽기 0 · 화면 닫힘 = 되돌리기 · 이미 굴린 줄 · 열린 귀속의 닫기 · 정리는 계속 돈다)
- 기대: .env 에 V3_STAGE_ROLLUP = 인비토 회사 id(쉼표 없이 하나 · 비밀값 아님) → 적재 0건 확인 → `pm2 restart targetup-backend --update-env`
- 확인: 재시작 뒤 12분 안 로그 「[send-ledger-rollup] 굳힘 a · 닫음 b · 굴림 n · 어긋남 d · 실패 f」 · 서버 셸 한 줄 `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT cells_state, count(*) AS n, sum((drift<>0)::int) AS drifted FROM campaign_send_rollup GROUP BY 1 ORDER BY 1;"` · 실패 · 어긋남이 굴림보다 많으면 멈추고 그 로그 줄부터
- 결과: (대기)

### C154-P1 · 실측(ENV-1 뒤 · 읽기 전용 · 사내 회사 = 합성 번호)
- 카드: C154
- 단계: 배포 뒤
- 선행: C154-ENV-1(굴림 로그가 한 번 나온 뒤)
- 기대: ① 발송 결과 화면에서 캠페인 3건의 통신사별 성공 · 실패 수 = 그 캠페인의 campaign_carrier_results 여덟 키 줄(알뜰폰 따로) ② 그 3건의 상태 줄 success · fail = campaigns.success_count · fail_count · drift 0 ③ 성과 화면 띠의 통신사 성공률 = ①의 30일 합으로 손 계산한 값(알뜰폰을 그 망에 더함 · 미상 실패 제외) ④ 발송 3일 안에 굴린 캠페인 = cells_state open · matched + unmatched = 성공한 번호 수
- 확인: 넷 다 일치 · 다르면 멈추고 원인부터(명령은 그때 하나씩)
- 결과: (대기)

### C154-ENV-2 · 굴리기 전체 열기(V3_STAGE_ROLLUP = *)
- 카드: C154
- 단계: ENV
- 선행: C154-P1 일치 · 하루 관찰(실패 · 어긋남 로그 0 · MySQL 부하 이상 없음) · **C154-M1 을 `all` 로 다시 실행해 verdict pass**(전 회사의 창 안 캠페인이 쓰는 표 전부)
- 의미 바꿈: 예(요금제가 되는 전 회사의 확정 캠페인 낱행을 읽는다 · 한 회차 40초 예산 · 20캠페인 · 5,000줄씩 · 문장마다 5초 상한)
- 기대: .env 의 V3_STAGE_ROLLUP = * → 적재 0건 확인 → restart --update-env
- 확인: 굴림 로그 · 밀림(끝난 지 하루 넘게 상태 줄이 없는 캠페인 수) = 서버 셸 한 줄(그때 안내) · 발송 시간대의 큐 지연 변화 없음
- 결과: (대기)

### C154-S1 · 직원 실측(ENV-1 뒤 열흘 = 첫 귀속이 닫힌 뒤)
- 카드: C154
- 단계: 사후
- 선행: C154-ENV-1 + 10일(귀속 창 7일 + 여유 3일)
- 기대: 설계서 §6 직원 지시문(성과 화면 「고객 묶음별 성과」 카드의 숫자 · 「이 묶음에 보내기」 → 한 줄로 묻기 2단계 · 통신사 띠 · 담당자 계정에는 카드가 없음)
- 확인: 지시문 줄마다 본 대로
- 결과: (대기)

### C155-H1 · 한줄로 배포(한 줄로 묻기 답 화면 = 대화 이어 가기 + 표 위 막대 그래프 · 백엔드 + 프론트 · DDL 0 · ENV 0 · C154 · C156 · C157 과 같은 빌드 한 번)
- 카드: C155
- 단계: 한줄로 배포
- 선행: 설계 Codex 2R approve · 구현 Codex approve · 단위 전체 초록 · 커밋(Harold) · push
- 기대: 설계서 docs/2026-11-22-c155-ask-answer-conversation-design.md · 답 화면 아래 「이어서 묻기」 입력 + 「묻기 n크레딧」 · 문답이 위에서 아래로 쌓인다 · 앞 문답의 표는 「표 n개 보기」로 접힘 · 표 위 막대 · 칩은 입력 칸에 넣기만 · 열 문답이면 「새 대화」 · 옛 화면 번들의 요청(앞 문답 없음) = 지금과 같은 응답 · 미가입 · 직접발송 무변화
- 확인: C154-H1 과 같은 배포 · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "HISTORY_INVALID" backend/dist/routes/ai-line.js && grep -c "citationMessages" backend/dist/utils/citations.js` · 화면 = 사내 계정으로 한 번 묻고 이어 묻기(크레딧 5 + 5)
- S1: 설계서 §6 직원 지시문 1 ~ 5
- 결과: C154-H1 과 같은 배포(1122 14:11 · 80ecc433) · dist HISTORY_INVALID 1 · citationMessages 3 · 화면 확인(이어 묻기) = 아직

### C156-S0 · 배포 앞 확인(읽기 전용 · 지난 페이지뷰에 표식 글자가 든 줄 0) · ★ 배포 앞
- 카드: C156
- 단계: 사전
- 선행: 없음(새 코드가 없어도 돈다)
- 기대: 최근 40일 페이지뷰 가운데 주소의 쿼리에 hanjul_link=1 칸이 든 줄 = 0(배포 뒤에는 그 칸으로 시작한 방문이 「한줄로 메시지 링크」 줄로 읽힌다)
- 확인: 0 · 서버 셸 한 줄 `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT count(*) AS marked FROM cdp_events WHERE event_name = 'page_view' AND occurred_at > NOW() - INTERVAL '40 days' AND COALESCE(substring(split_part(properties->>'url', '#', 1) from '[?](.*)$') ~ '(^|&)hanjul_link=1(&|$)', false);"` · 0 이 아니면 push 하지 않고 그 수를 보고(표식 이름을 바꾼다)
- 결과: 1122 Harold 실행(커밋 80ecc433 뒤 · push 앞) · marked = 0(최근 40일 페이지뷰에 hanjul_link=1 칸이 든 줄 없음) → 표식 이름 그대로

### C156-H1 · 한줄로 배포(문자 링크 유입 가리기 · 백엔드 + 프론트 · DDL 0 · SHORT_URL_INFLOW_TAG 비운 채 · C154 · C155 · C157 과 같은 빌드 한 번)
- 카드: C156
- 단계: 한줄로 배포
- 선행: 설계 Codex 3R approve · 구현 Codex approve · 실 PG · 단위 초록 · C156-S0 = 0 · 커밋(Harold) · push
- 기대: 설계서 docs/2026-11-22-c156-message-link-inflow-design.md · 명단(SHORT_URL_INFLOW_TAG)이 비어 있는 동안 추적 링크가 넘겨주는 주소 = 지금과 글자 그대로 같다(넘겨주기 길에 DB 읽기 · 대기 추가 0 · 등록 도메인 기억 채우기도 조회 0) · 유입 경로 카드 = 표식으로 시작한 세션이 없으므로 줄 변화 0 · 수집 허용 도메인 비교 = 같은 식(함수만 옮김)
- 확인: C154-H1 과 같은 배포 · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "inflowRedirectUrl" backend/dist/routes/short-url.js && grep -c "startInflowOriginRefresher" backend/dist/app.js` · 추적 링크 하나를 눌러 주소가 그대로인지(사내 계정)
- 결과: C154-H1 과 같은 배포(1122 14:11 · 80ecc433) · dist inflowRedirectUrl 1 · startInflowOriginRefresher 1 · C156-S0 = 0 · SHORT_URL_INFLOW_TAG 비움(닫힘) · 추적 링크 눌러 보기 = 아직

### C156-ENV-1 · 사내 회사에 유입 표식 열기(SHORT_URL_INFLOW_TAG = 인비토 회사 id 하나)
- 카드: C156
- 단계: ENV
- 선행: C156-H1
- 의미 바꿈: 예(그 회사의 추적 링크가 등록된 자사몰 도메인의 단순한 주소로 넘어갈 때 주소 끝에 hanjul_link=1 한 칸이 붙는다 · 그 밖 주소 · 다른 회사 = 그대로 · 60초마다 등록 도메인 조회 하나 · 비우면 닫힘 = 되돌리기)
- 기대: .env 에 SHORT_URL_INFLOW_TAG = 인비토 회사 id → 적재 0건 확인 → restart --update-env
- 확인: 설계서 §6 직원 지시문 1 ~ 4(자사몰 주소 = 표식 붙음 · 블로그 주소 · # 이 든 주소 = 그대로 · 성과 화면 「유입 경로」에 「한줄로 메시지 링크」 줄)
- 결과: (대기)

### C156-ENV-2 · 유입 표식 전체 열기(SHORT_URL_INFLOW_TAG = *)
- 카드: C156
- 단계: ENV
- 선행: C156-ENV-1 확인 · 하루 관찰(링크가 깨졌다는 접수 0)
- 의미 바꿈: 예(자사몰 도메인을 등록한 전 회사의 추적 링크 · 한 회사의 링크가 깨지면 명단을 회사 id 목록으로 바꿔 그 회사만 뺀다)
- 기대: .env 의 SHORT_URL_INFLOW_TAG = * → 적재 0건 확인 → restart --update-env
- 확인: 추적 링크 누름 뒤 에러 로그 0 · 유입 경로 카드의 새 줄
- 결과: (대기)

### C157-H1 · 한줄로 배포(한 줄로 묻기 보내는 방법 넓히기 = 문자 종류 · 칼럼 더 넣기 · 고객별 매장 번호 · 나눠 보내기 · 서버 적재 · 백엔드 + 프론트 · DDL 0 · ENV 0 · C154 · C155 · C156 과 같은 빌드 한 번)
- 카드: C157
- 단계: 한줄로 배포
- 선행: 설계 Codex 6R approve · 구현 Codex approve · 실 PG · 단위 초록 · 커밋(Harold) · push
- 기대: 설계서 docs/2026-11-22-c157-ask-send-options-design.md · 한 줄로 묻기 2단계에 「문자 종류」 칩(SMS · LMS · MMS + 1통 값) · 3단계 카드의 「칼럼 더 넣기」 · MMS 이미지 줄 · 4단계 「고객별 매장 번호」 · 「나눠 보내기」 · 보내기 = 서버가 명단을 싣고 고정(POST /api/ai-line/ask/stage)한 뒤 확인 창 · 확정에 명단 서명 · 옛 화면 번들(배포 때 열려 있던 탭)은 /ask/audience 가 남아 있어 끝까지 보낸다 · AI 한줄로의 서버 적재 = 같은 순서 · 같은 응답(마감 함수만 옮김) · 미가입 · 직접발송 무변화
- 확인: C154-H1 과 같은 배포 · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "/ask/stage" backend/dist/routes/ai-line.js && grep -c "sealServerStaging" backend/dist/routes/ai.js backend/dist/routes/ai-line.js` · 화면 = 사내 계정으로 2단계의 문자 종류 칩이 보이는지
- S1: 설계서 §6 직원 지시문 1 ~ 6(6 = 합성 번호 회사에서만)
- 결과: C154-H1 과 같은 배포(1122 14:11 · 80ecc433) · dist /ask/stage 3 · sealServerStaging 1 · 화면 확인(문자 종류 칩) = 아직 · S1 대기

### C158-H1 · 한줄로 배포(대행발송 접수 거절 = 반려 + 사유 · 고객 글 「장비 문제」 삭제 · 다시 진행 뒤 장애 셈 · 대기 새로 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C158
- 단계: 한줄로 배포
- 선행: 구현 Codex approve · 단위 전체 · 실 PG 초록 · 커밋(Harold · 이 세션 파일만)
- 기대: 검사 문자가 차단된 URL 등 문안 사유로 접수 거절되면 첫 검사에서 바로 멈추고 「사유: …」 문자 · 15분 재검사 0 · 「장비 문제」 글 0 · 다시 진행하면 15분 대기 없이 검사 · 그 밖의 검사(통과 · 차단 · 시간 초과) = 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe + 프론트 빌드 · 적재 0건 한 줄 → 재시작 · online · S1 = 다음 자연 발생 때(접수 거절 건의 사건이 spam_rejected 로 남는지)
- S1: `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT to_char(created_at AT TIME ZONE 'Asia/Seoul','MM-DD HH24:MI:SS') AS at, kind, left(payload::text, 160) AS payload FROM agency_send_events WHERE kind IN ('spam_rejected', 'spam_check_error') AND created_at > NOW() - INTERVAL '7 days' ORDER BY created_at DESC LIMIT 10;"`
- 당일 조치: 1122 · BUGS B-1122-3 · 12:33 접수 a0d9fb37 = test_failed · 13:00 · 승인 없음 → 12:36:04 운영자 강제 승인(Harold 실행 · status approved · final_test_at NOW · 사건 approved via operator_force) → 12:39:03 queued(count 96866 · staged 96866 · 캠페인 a64ab381) → 12:44 캠페인 scheduled 13:00 · sent_count 96866 · 수신거부 = 그 회사 목록 0건 · 치환 변수 0
- 결과: C154-H1 과 같은 배포(1122 14:11 · 80ecc433) · dist spamGatewayRejectionOf 1 · buildSendRejectedNotify 2 · S1 = 다음 자연 발생 때

### C159-H1 · 한줄로 배포(접수 거절 사유를 스팸 검사를 쓰는 전 기능에 표시 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C159
- 단계: 한줄로 배포
- 선행: 설계 Codex 3R approve · 구현 Codex 2R approve · 단위 전체 13,892 · 실 PG 전체 1,020 통과(1122) · 커밋(Harold · 이 세션 파일만 = scratch/c154/paths-c159.txt 30개)
- 기대: 설계서 docs/2026-11-22-c159-spam-send-rejection-all-flows-design.md · 검사 문자가 문안 사유로 접수 거절되면 자동발송 · 자동마케팅 · 플래너 · 여정 · AI 한줄로가 「검사를 마치지 못했어요」가 아니라 사유를 말한다 · 글자 반려 · 통과 · 차단 · 시간 초과 = 변화 0 · 미가입 · 직접발송 = 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe + 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "runSpamVariantWithRegenerate" backend/dist/utils/spam-test-queue.js && grep -c "operatorRejectedReason" backend/dist/utils/continuous-operator-policy.js && grep -c "plannerRejectedReason" backend/dist/utils/planner-copy.js` · 재시작 뒤 에러 로그 새 종류 0
- S1: 설계서 §6 직원 지시문 1 · 2(사내 계정 · 시험 주소) 또는 자연 발생 때 `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT to_char(created_at AT TIME ZONE 'Asia/Seoul','MM-DD HH24:MI:SS') AS at, kind, left(payload::text, 160) AS payload FROM agency_send_events WHERE kind = 'spam_rejected' AND created_at > NOW() - INTERVAL '7 days' ORDER BY created_at DESC LIMIT 5;"`
- 결과: 배포 1122 16:23(c265eea3 · Harold 실행 = pull · 백엔드 build:safe · 프론트 build:safe · pm2 reload) · 서버 HEAD c265eea3 · dist runSpamVariantWithRegenerate 3 · operatorRejectedReason 3 · plannerRejectedReason 4 · targetup-backend online(↺ 31 → 32 · unstable restarts 0 · uptime 2m 시점) · 재시작 뒤 에러 로그 = 부팅 때마다 찍히는 demo-data 한 줄뿐(새 종류 0) · 적재 중 0건 · S1 = 자연 발생 또는 직원 지시문 때

### C160-S0 · 배포 앞 실측(읽기 전용 · 켜진 자동발송의 저장 문안에 든 %조각%)
- 카드: C160
- 단계: 사전
- 선행: 없음(코드 무관 · 읽기 전용 SELECT · 시험 그릇 t_tpl 에서 문법 확인 1122)
- 기대: 설계서 docs/2026-11-22-c160-unknown-variable-design.md §7 · 배포하는 순간 켜진 자동발송 가운데 그 회사 매핑에 없는 조각이 든 것은 「빈칸으로 나감」에서 「그 회차 실패 + 사유」로 바뀐다 → 건마다 먼저 본다. 출력 = 자동발송마다 조각 이름들 · 그 회사 커스텀 칼럼 이름들 → AI 가 기본 칼럼 이름 · 별칭(standard-field-map)과 대조해 없는 이름만 골라 보고(16진수 두 글자 조각 = 주소 인코딩이면 무시 · 배포 뒤에는 조각이 아니다)
- 확인: 서버 셸 한 줄 `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT ac.company_id, ac.id, ac.campaign_name, array_agg(DISTINCT m[1]) AS tokens, (SELECT array_agg(d.field_label ORDER BY d.field_label) FROM customer_field_definitions d WHERE d.company_id = ac.company_id AND (d.is_hidden = false OR d.is_hidden IS NULL)) AS custom_labels FROM auto_campaigns ac CROSS JOIN LATERAL unnest(ARRAY[ac.message_content, ac.fallback_message_content, ac.generated_message_content]) AS t(txt) CROSS JOIN LATERAL regexp_matches(coalesce(t.txt, ''), '%([가-힣A-Za-z_][^%[:space:]]{0,19})%', 'g') AS m WHERE ac.status = 'active' GROUP BY ac.company_id, ac.id, ac.campaign_name ORDER BY ac.company_id, ac.campaign_name;"`
- 결과: 1123 Harold 서버 출력 = 0행(켜진 자동발송 가운데 저장 문안 셋에 %조각% 이 든 것 0건) = 배포로 「그 회차 실패」로 바뀌는 켜진 자동발송 0 · 일시정지 · 삭제 상태는 이 셈 밖(다시 켜면 회차 실행 판정이 본다)

### C160-H1 · 한줄로 배포(없는 변수 = 확정 · 저장에서 막음 + 사유 · 주소 인코딩 보존 · 확정 때 커스텀 칼럼 매핑 싣기 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C160
- 단계: 한줄로 배포
- 선행: C160-S0 출력을 Harold 와 같이 본 뒤 · 설계 Codex 5R approve · 구현 Codex 8R approve · 단위 전체 846파일 13,980건 · 실 PG 전체 112파일 1,023건 통과(1122) · 백엔드 · 프론트 tsc 0 · 프론트 production 빌드 통과 · 커밋(Harold · 이 세션 코드 · 시험 · 문서 = scratch/c160/paths.txt · status 기록은 공용이라 미커밋)
- 기대: 설계서 §0-1 · §4 · 본문에 그 회사 매핑에 없는 %이름% 이 든 글 = 캠페인 생성 · 발송 · 직접발송 · 예약 수정 · 공용 발송 길 · 자동발송 저장에서 400 「고객 정보에 없는 변수(%…%)는 보낼 때 빈칸이 돼요. 있는 항목으로 바꾸거나 지워 주세요.」 · 자동발송 회차 = 실패 + 사유(2시간 전 담당자 알림에 줄 둘) · 플래너 = 보류 + 문안비 되돌림 · 한글 주소 링크의 인코딩 글자가 그대로 나간다 · 변수가 없는 글 · 주소록 칸 · 매핑에 있는 이름 = 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe + 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄 `cd /home/administrator/targetup-app/packages && grep -c "findSendCopyIssue" backend/dist/utils/send-placeholder-gate.js && grep -c "encodedPercentStarts" backend/dist/utils/var-tokens.js && grep -c "UNKNOWN_VARIABLE" backend/dist/utils/planner-executor.js && grep -c "mergeStoredVarMappings" backend/dist/utils/direct-send-worker.js` · 재시작 뒤 에러 로그 새 종류 0
- S1: 설계서 §6 직원 지시문 1 ~ 6(사내 테스트 계정 · 받는 번호 = 직원 본인 휴대폰)
- 결과: 배포 1123(23f66e0f · Harold 실행 = git pull · 백엔드 build:safe · 프론트 build:safe · pm2 reload · ★ 적재 0건 한 줄 조건 없이 reload · 배포 뒤 적재 단계(preparing · queued · processing) 캠페인 0행(1123 Harold 출력) = 걸려 남은 적재 0) · 서버 HEAD 23f66e0f(커밋 2026-11-23 07:15:25 +0900) · dist findSendCopyIssue 3 · encodedPercentStarts 6 · UNKNOWN_VARIABLE 2 · mergeStoredVarMappings 1 · frontend/dist/index.html 11-23 07:39 · targetup-backend online(uptime 43s · restarts 33 · unstable restarts 0 · script path dist/app.js) · 에러 로그 마지막 줄 00:41(재시작 전 메트로시티 싱크 속도 제한 · demo-data) = 재시작 뒤 새 줄 0 · S1 = 설계서 §6 직원 지시문 때

### C161-DDL-1 · 비토엔진 발신번호 거울 결과 표 둘(B-1124-3 · 설계서 docs/2026-11-24-callback-bito-sync-design.md §3 DDL-1 · DDL-2) · ★ 배포 앞
- 카드: C161
- 단계: DDL
- 선행: 없음(새 표 둘 · 새 코드는 표가 없으면 관리 화면 칸 없음 · 결과 저장 503 DB_MIGRATION_PENDING)
- 의미 바꿈: 아니오(새 표)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, count(*) FROM information_schema.columns WHERE table_name IN ('bito_sender_sync', 'bito_sender_sync_round') GROUP BY 1 ORDER BY 1;
- 확인: bito_sender_sync 8칸 · bito_sender_sync_round 2칸
- 결과: 1125 Harold 서버 출력 = SET · CREATE TABLE · CREATE TABLE · bito_sender_sync 8 · bito_sender_sync_round 2(서버 HEAD 81028acd 에서 · push 전)

> C161-RB-1(되돌리기 · 새 코드를 내린 뒤에만) = DROP TABLE IF EXISTS bito_sender_sync, bito_sender_sync_round;

```sql ddl:C161-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS bito_sender_sync (
  company_id uuid NOT NULL,
  phone varchar(20) NOT NULL,
  agent_send_id varchar(100) NOT NULL,
  customer_id integer,
  outcome varchar(24) NOT NULL,
  reason text,
  round_at timestamptz NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, phone, agent_send_id)
);
CREATE TABLE IF NOT EXISTS bito_sender_sync_round (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  round_at timestamptz NOT NULL
);
```

### C161-H1 · 한줄로 배포(1124 오류접수 넷 = 화면 글자 복사 B-1124-1 · 대행 스팸 그대로 보내기 B-1124-2 · 발신번호 비토 거울 입구 B-1124-3 · 백엔드 + 프론트 · DDL 1 = C161-DDL-1 배포 앞 · ENV 0 = 비토 입구는 BITO_SENDER_SYNC_TOKEN 이 비어 있는 동안 503)
- 카드: C161
- 단계: 한줄로 배포
- 선행: C161-DDL-1 · 복사 Codex 구현 2R approve · 대행 Codex 구현 13R approve · 비토 거울 Codex 구현 13R approve(1125) · 실 PG 전체(1125 · 117 / 1,059) · 단위 전체(1125 · 14,112 전부 통과) · 커밋(Harold · 이 세션 파일만 · 다른 세션 미커밋 제외) · push
- 기대: 설계서 셋(docs/2026-11-24-copy-selection-root-design.md · docs/2026-11-24-agency-spam-override-design.md · docs/2026-11-24-callback-bito-sync-design.md) · 대행 그대로 보내기 = 통신사 막힘 접수의 로그인 상세에만 단추 · 비토 입구 = ENV 넣기 전 503 · 슈퍼관리자 발신번호 목록 「비토 허용번호」 칸 = 결과가 오기 전엔 V 회사 번호에 「확인 중」
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · 서버 셸 한 줄로 dist grep(overrideSpamBlockTx · listBitoSenderCompanies · installSelectionClickGuard 각 1 이상) · 재시작 뒤 에러 로그 새 종류 0
- 결과: 1125 Harold 서버 출력 = push 1b0b3b14(pre-push 단위 전체 통과 · 실 PG 스탬프 119 / 1,069) · git pull · HEAD 1b0b3b14 · 백엔드 build:safe 13:06(「[verify-dist] 통과 — .js 924개 문법 · 두 판 3696개 파일 일치」 · app.js 67198 bytes) · 프론트 build:safe(lazy 청크 58건 실존 · 비literal 동적 import 0) · C161-ENV-1 을 같은 창에서 먼저 넣음 · 적재 0(loading=0 · MySQL 큐 11표 대기 0) → pm2 restart targetup-backend --update-env · online · uptime 20s · restarts 3 · unstable 0 · script path dist/app.js · dist grep overrideSpamBlockTx 2 · listBitoSenderCompanies 2(프론트 함수 이름은 빌드가 줄여 grep 대상에서 뺌) · 토큰 없이 GET /api/bito-sync/sender-numbers = 403(ENV 읽음 · 503 아님 · 로그 「[bito-sync] 입구 거절 403 ip=58.227.193.62」) · 재시작 뒤 에러 로그 새 종류 0(10:2x 「File is password-protected」 = 재시작 전 고객 업로드) · 재확인 13:38 = 재시작 뒤 줄 = 시험 403 한 줄 + 합성 데이터 안내 한 줄(새 종류 0) · 동기화 회차 1초 전

### C161-ENV-1 · 비토 거울 한줄로 입구 열기(BITO_SENDER_SYNC_TOKEN · BITO_SENDER_SYNC_IPS)
- 카드: C161
- 단계: ENV
- 선행: C161-H1 · C161-DDL-1
- 의미 바꿈: 예(비토 서버 58.227.193.65 가 전용 토큰으로 V 회사 등록 번호 목록을 읽고 결과를 적는다 · 그 밖의 출발지 · 토큰 = 403 · 401)
- 기대: .env 에 BITO_SENDER_SYNC_TOKEN = 새로 만든 긴 무작위 값(비밀값 · 화면 · 문서 · 채팅에 남기지 않는다) · BITO_SENDER_SYNC_IPS = 58.227.193.65 → 적재 0건 확인 → `pm2 restart targetup-backend --update-env`
- 확인: 비토 서버(.65)에서 토큰을 실은 GET /api/bito-sync/sender-numbers = 200 · 다른 곳에서 같은 요청 = 403(nginx 경유 실측 · 설계서 §6 1R #8)
- 결과: 1125 = .env 두 줄(이름 · 길이만 출력 = TOKEN 64 · IPS 13 · 값 비출력 · 토큰 원본 노트북 임시 파일은 ENV-2 뒤 지움 = TOKEN_FILE_REMOVED) · C161-H1 재시작에 함께 실음(--update-env) · 62번에서 토큰 없이 = 403(ip=58.227.193.62) · .65 에서 토큰 실은 목록 GET 200 = ENV-2 첫 회차가 목록을 받아 161개를 넣고 결과를 저장함(bito_sender_sync_round 13:31:43 KST)

### C161-ENV-2 · 비토 동기화 작업자 켜기(HANJUL_SENDER_SYNC_URL · HANJUL_SENDER_SYNC_TOKEN · 비토 관리 API drop-in)
- 카드: C161
- 단계: ENV
- 선행: C161-ENV-1 · 비토 관리 API 배포(비토 커밋 ddbe15d · 비토 저장소 status/DEPLOY-RUNBOOK.md §3-1 · 파일 = web/api/workers/hanjul-sender-sync-worker.js · web/api/server.js · 배포만으로 작업자 꺼짐 = 동작 변화 0)
- 의미 바꿈: 예(60초마다 V 회사 번호를 비토 허용 발신번호에 넣기만 · 지우기 · 끄기 0 · 금강제화 첫 회차에 161개)
- 기대: 비토 관리 API drop-in(root 600 · 기존 zz-ai-mapping.conf 와 같은 방식)에 HANJUL_SENDER_SYNC_URL = https://hanjul.ai · HANJUL_SENDER_SYNC_TOKEN = C161-ENV-1 과 같은 값 → 비토 관리 API 재시작(비토 런북)
- 확인: 2분 뒤 한줄로 슈퍼관리자 발신번호 관리 「금강제화」 번호 = 「비토 등록됨」 · 비토 콘솔 금강제화 허용 발신번호 161개(등록자 hanjul-sync) · 비토 관리 API 로그 「[hanjul-sender-sync]」 오류 0
- 결과: 1125 Harold 서버 출력 = 비토 관리 API 배포(ddbe15d · 런북 §3-1-a 워커 --create GW_DEPLOY_OK 13:22 · §3-1 server.js GW_DEPLOY_OK 13:23 · 새 PID 93117 ERROR 0 · sync_lines 0) → 특부가 admin-security.js(비토 5446b99 · 그쪽 카드 1 ~ 6 · PID 93517 ERROR 0 · 직원 세션 60분 실측 id 383 · 긴 세션 0) → /etc/bito-gateway/hanjul-sender-sync.env(root 0600) + drop-in zz-hanjul-sender-sync.conf · daemon-reload · restart · active · URL len 17 · TOKEN len 64(값 비출력) · 새 PID 94695 ERROR 0 · 「[hanjul-sender-sync]」 0줄 · 비토 customer_sender_number created_by hanjul-sync 161 · audit HANJUL_SYNC_INSERT 161 · 한줄로 bito_sender_sync = bb1fc50b… V0007 registered 161 · 마지막 회차 13:31:43 KST(조회 41초 전) · 비토 push 3a78671..5446b99(ddbe15d · 5446b99) · 화면 확인 = C161-S1

### C161-S1 · 직원 실측(설계서 셋의 직원 지시문 · 복사 §5 · 대행 §5 · 비토 거울 §5)
- 카드: C161
- 단계: 직원 실측
- 선행: C161-H1(복사 · 대행) · C161-ENV-2(비토 거울)
- 기대: 지시문 줄마다 「맞음」 · 비토 거울 §5 8번(모듈 실발송 둘)은 Harold
- 확인: 직원 시트 회신

### C162-H1 · 한줄로 배포(대행 접수 실수 잡기 = 빈 자리 OOO점 · [매장명] · 점점 · 빈 값 행 + 한 파일 여러 건 = 시세이도 1안 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C162
- 단계: 한줄로 배포
- 선행: 설계 Codex 7R · 구현 Codex 9R approve · 여정 시험 파싱 한 번(push 관문 60초 초과 · Harold 「고치고 진행」 · Codex 2R approve) · 실 PG 전체(1125 · 119 / 1,071 · 스탬프) · 단위 전체(1125 · 14,168 전부 통과 · pre-push 와 같은 npm test) · 커밋(Harold · 이 세션 36 파일만 = scratch/c162/paths.txt · 다른 세션 미커밋 제외) · push
- 기대: 설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md · 원스텝 = 빈 자리 상자(명단 열 · 직접 이름 · 그대로 두기) · 요청서 여러 건 파일 = 건 칩 · 메일 = 짝마다 접수 · 이미지 이름 맞추기 · 승인 = 빈 자리 있으면 확인 한 번(409 BLANK_ACK_REQUIRED) · 미가입 · 직접발송만 쓰는 회사 = 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe · 프론트 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep(findAgencyBlanks · planAgencyWorkbook · BLANK_ACK_REQUIRED 각 1 이상) · 이메일 접수 워커 시작 줄 · 재시작 뒤 에러 로그 새 종류 0
- 결과: 1125 Harold 서버 출력 = push 8c920ec3(pre-push 단위 전체 통과 · 실 PG 스탬프 119 / 1,071) · git pull 1b0b3b14..8c920ec3 Fast-forward 36 파일 2739+ 130- · 백엔드 build:safe 15:40:53(「[verify-dist] 통과 — .js 926개 문법 · 두 판 3704개 파일 일치」 · app.js 67198 bytes) · 프론트 build:safe(lazy 청크 58건 실존 · 비literal 동적 import 0 · 빌드 성공) · 적재 0(loading=0) → pm2 reload targetup-backend · online · uptime 67s · restarts 4 · unstable 0 · script path dist/app.js · HEAD 8c920ec3 · dist grep findAgencyBlanks 3 · planAgencyWorkbook 2 · BLANK_ACK_REQUIRED 2 · 15:44:43 「[agency-mail] 이메일 접수 워커 시작」 · 재시작 뒤 에러 로그 = 15:45:44 [demo-data] 한 줄(13:11:45 와 같은 종류 · 새 종류 0)

### C162-H2 · 한줄로 배포(대행 여러 건 접수 고침 = 짝의 기준 요청서 바로 뒤 시트 · 같은 뜻 이름 고객명 = 이름 = 성함 · 한 파일 안 짝 건 수 상한 없음 · 짝 파일 한 번 읽기 · 백엔드만 · DDL 0 · ENV 0 · 프론트 0)
- 카드: C162
- 단계: 한줄로 배포
- 선행: C162-H1 · Codex 상한 1R · 짝 8R · 같은 뜻 8R approve · 실 PG 전체(1125 · 119 / 1,073 · 스탬프) · 단위 전체(1125 · 861 파일 14,220 실패 0 · pre-push 와 같은 npm test) · 커밋(Harold · 이 세션 17 파일만 = scratch/c162/paths2.txt · 약관 세션 미커밋 4 파일 제외) · push
- 기대: 설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §6-1-2 · 명단 시트 이름이 「…리스트」 · 「…명단」이거나 휴대폰 열이 있으면 요청서 바로 뒤 시트가 그 요청서의 명단 · 문안 [고객명] · %고객명% ↔ 명단 「이름」 · 「성함」 열을 저절로 잇고 회신 · 알림 줄에 적음 · 한 파일 12짝 = 12건 · 숨김 탭이 있는 여러 건 파일 = 안내 반려 · 화면 접수(직접 작성) · 미가입 · 직접발송만 쓰는 회사 = 변화 0
- 확인: 서버 HEAD · 백엔드 build:safe · 적재 0건 한 줄 → 재시작 · online · dist grep(agencyRowsLookLikeList · synonymColumn · readAgencyWorkbook 각 1 이상 · 셋 다 이 커밋에서 처음 들어온 이름 = git log -S) · 이메일 접수 워커 시작 줄 · 재시작 뒤 에러 로그 새 종류 0
- 결과: 1125 Harold 서버 출력 = push 6c8e4f76(pre-push 단위 전체 통과) · git pull 8c920ec3..6c8e4f76 Fast-forward 17 파일 878+ 152- · 백엔드 build:safe 19:23:34(「[verify-dist] 통과 — .js 926개 문법 · 두 판 3704개 파일 일치」 · app.js 67198 bytes) · 프론트 빌드 없음(변경 0) · 적재 0(loading=0) → pm2 reload targetup-backend · online · uptime 2m · restarts 5 · unstable 0 · script path dist/app.js · HEAD 6c8e4f76 · dist grep agencyRowsLookLikeList 2 · synonymColumn 7 · readAgencyWorkbook 1 · 19:28:27 「[agency-mail] 이메일 접수 워커 시작」 · 재시작 뒤 에러 로그 = 19:29:28 [demo-data] 한 줄(15:45:44 와 같은 종류 · 새 종류 0) · 재시작 전 18:35:28 campaigns.ts:1930 PG 22001(문자열 길이 초과 · 직접발송 준비분 적재 자리 · 이번 변경 파일 아님 · 8c920ec3 판에서 난 것 · 어느 열 · 누구 요청인지 미확인) = 기록만

### C162-S1 · 실측(인비토 시험 회사 · 도달 불가 합성 번호)
- 카드: C162
- 단계: 실측
- 선행: C162-H1 · C162-H2
> 1126 직원 지시문(10단계 · 인비토 계정 · 세 짝 한 파일 · OOO점 · [고객명] · ㅇㅇㅇ님 · 메일 재접수 · 끝나면 전부 발송 취소) = 대화로 Harold 에게 전달 · 원문 = 설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §17
- 기대: 원스텝에 시세이도 꼴 파일(요청서 · 고객리스트 짝 다섯) = 「요청서 5건」 칩 · 첫 건 빈 자리 상자 · 접수 뒤 상세 이름 「파일명 / 정기문자(생일_PT)」 · 오른쪽 테스트 명단 = 담당자 · (H2) 메일에 팀장 시험 파일 꼴(요청서 시트 + 「…리스트」 시트 다섯 짝 · 명단 열 「이름」 · 문안 [고객명]) = 5건 접수 · 회신에 「문안의 [고객명] 자리는 명단 「이름」 열 값으로 고객마다 채웁니다.」
- 확인: Harold 화면 · 직원 메일 회신

### C163-H1 · 한줄로 배포(번호 칸 폭 판정 한 곳 = 뿌리 R108 · 직접발송 · 알림톡 적재 · 주소록 · 대행 접수 · 브랜드 · 옛 동기 · 080 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C163
- 단계: 한줄로 배포
- 선행: Codex 설계 5R · 구현 7R approve · 계약 R108-0 ~ 7 · 변이 15개 빨간불 · 실 PG 전체(1125 · 120 / 1,084 · 스탬프) · 단위 전체(1125 · 862 / 14,251) · 커밋(Harold · 이 세션 22 파일만 = scratch/c163/paths.txt · ROOT-LEDGER.md · BUGS.md 는 다른 세션 미커밋이 있어 제외) · push
- 기대: 설계서 docs/2026-11-25-phone-width-root-design.md · 번호(숫자) · 회신번호가 20자를 넘는 행만 적재에서 빠지고 확인 창 「번호 오류 제외 N명」 · 주소록 이름 50 · 기타 100 · 그룹 100 넘으면 400 그 문장 · 대행 담당자 다 넘으면 반려 · 칸 폭 안 값만 있는 요청 = 지금과 같은 응답 · 화면 · 건수(미가입 · 직접발송만 쓰는 회사 변화 0)
- 확인: 서버 HEAD · 백엔드 · 프론트 build:safe · 재시작 · online · dist grep(fitsPhoneColumn · varcharFitsSql · pickPhonesWithinWidth 각 1 이상) · 이메일 접수 워커 시작 줄 · 재시작 뒤 에러 로그 새 종류 0 · 적재 중 발송 0
- 결과: 1125 Harold 서버 출력 = push 17367a73(fb0f42ea..17367a73 · pre-push 단위 전체) · git pull 6c8e4f76..17367a73(다른 세션 약관 커밋 fb0f42ea = 약관 개정 + 로그인 안내 창 2쪽 · 화면만 · 이 배포로 함께 나감) · 백엔드 · 프론트 build:safe(Harold 「실행함」 · 출력 미첨부) · pm2 reload targetup-backend(적재 0건 한 줄 없이 실행 · 확인 시점 적재 중 0건) · HEAD 17367a73 · dist grep fitsPhoneColumn 3 · varcharFitsSql 2 · pickPhonesWithinWidth 2 · 프론트 dist/index.html 11-25 23:01 · online · uptime 36s · restarts 6 · unstable 0 · script path dist/app.js · 23:01:48 「[agency-mail] 이메일 접수 워커 시작」 · 재시작 뒤 에러 로그 새 줄 0 · 적재 중(preparing · queued · processing) 0건

### C163-S1 · 직원 확인(인비토 시험 회사 · 직원 본인 휴대폰 + 숫자 21개 잘못된 번호)
- 카드: C163
- 단계: 직원 실측
- 선행: C163-H1
- 기대: 설계서 §7 지시문 6줄 = 직접발송 확인 창 「발송 대상 1명」 · 「번호 오류 제외 1명」 · 주소록 「1건 저장 완료」 · 알림톡 확인 창 「번호 오류 제외 1명」
- 확인: 직원 시트 회신

### C164-H1 · 한줄로 배포 A(스팸 확인 판 재작성의 읽기 울타리 · 백엔드만 · DDL 0 · ENV 0 · 프론트 0)
- 카드: C164
- 단계: 한줄로 배포
- 선행: 0단계 서버 확인(1126 Harold 출력 = diag_plan 칸 0 · 확인 판 3 · 열린 판 0 · 여섯 이름표 밖 판 0 · 대행 진단 대기 0 · 스위치 켠 회사 = 테스트계정) · Codex 구현 1R approve · 실 PG 전체(1126 · 120 / 1,085 · 스탬프) · 단위 전체(862 / 14,251) · 커밋(Harold · 3 파일 = scratch/c164/paths-a.txt) · push
- 기대: 설계서 docs/2026-11-25-spam-diag-rewrite-design.md §15 2번 · 판 읽기(readDiagChecks)가 이름표 S1 · S2 · K1 · K2 · L1 · L2 만 판으로 본다 · 운영에서 읽기가 달라지는 행 0 · 이 판 = 배포 B 되돌리기 하한
- 확인: 서버 HEAD · 백엔드 build:safe · 재시작 · online · dist grep(spam-diag.js 「SKL」 1) · 이메일 접수 워커 시작 줄 · 재시작 뒤 에러 로그 새 종류 0 · 적재 중 발송 0
- 결과: 1126 Harold 서버 출력 = push 17367a73..e6c10867(pre-push 단위 전체 통과) · git pull 17367a73..e6c10867(Fast-forward · 3 파일) · 백엔드 build:safe(08:01:44 · 「[verify-dist] 통과」 .js 927 · 두 판 3,708 일치 · 빌드 성공 · app.js 67198 bytes) · 적재 0건 한 줄(loading=0) → pm2 reload targetup-backend(원장 도구의 restart-env 요구 = 다른 카드 대기 ENV 항목 · 이 커밋 새 env 이름 0 이라 reload) · pm2 status online · HEAD e6c10867 · dist grep 1 · uptime 3m · restarts 1(지난 확인 때 6 → 그 사이 셈이 0 으로 돌아가 있었음 · 원인 미검증) · unstable 0 · script path dist/app.js · 08:03:19 「[agency-mail] 이메일 접수 워커 시작」 · 재시작 뒤 에러 로그 = 08:04:20 demo-data 줄 하나(06:34 에도 있던 종류) · 적재 중(preparing · queued · processing) 0건

### C164-DDL-5 · spam_filter_tests.diag_plan(확인 판 계획 · 설계서 docs/2026-11-25-spam-diag-rewrite-design.md §11) · ★ 배포 앞
- 카드: C164
- 단계: DDL
- 선행: C164-H1 · 슈퍼관리자에서 테스트계정 스위치 끔(설계서 §15 4번)
- 의미 바꿈: 아니오(빈 칸 추가 · 옛 코드(배포 A)는 읽지 않는다 · 새 코드는 칸이 없으면 화면 입구 503 · 일꾼 · 대행은 판 없음으로 접는다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT (SELECT data_type FROM information_schema.columns WHERE table_name = 'spam_filter_tests' AND column_name = 'diag_plan') AS diag_plan_type, (SELECT COUNT(*) FROM companies WHERE spam_diag_enabled) AS switch_on, (SELECT COUNT(*) FROM spam_filter_tests WHERE source = 'spam_diag' AND status IN ('queued', 'active')) AS plates_open;
- 확인: SET · ALTER TABLE · jsonb · 0 · 0 한 줄
- 결과: 1126 Harold 서버 실행(테스트계정 스위치 끈 뒤 · psql 한 줄) = SET · ALTER TABLE · diag_plan_type jsonb · switch_on 0 · plates_open 0 = 기대와 같음

> C164-DDL-5 · 배포 앞 · 빈 칸 추가(표 다시 쓰기 0) · 되돌리기 = 남겨도 무해(일반 검사 문장이 읽지 않는다 · 설계서 §15)

```sql ddl:C164-DDL-5
SET lock_timeout = '3s';
ALTER TABLE spam_filter_tests ADD COLUMN IF NOT EXISTS diag_plan jsonb;
```

### C164-H2 · 한줄로 배포 B(스팸 확인 판 재작성 본 구현 · 백엔드 + 프론트)
- 카드: C164
- 단계: 한줄로 배포
- 선행: 본 구현(설계서 §12 · tdd) · Codex 구현 approve · 실 PG · 단위 전체 · 커밋 · push · 그날 = 슈퍼관리자에서 테스트계정 스위치 끔 → DDL-5(spam_filter_tests.diag_plan jsonb · 원문 = 설계서 §11 · 배포 직전에 이 원장의 「배포 앞」 항목으로 올린다) → 배포
- 기대: 설계서 §15 4번 · 배포 뒤 확인 → 스위치 켬 · 스위치 꺼진 회사 = 동작 변화 0(§13)
- 확인: 서버 HEAD · 백엔드 · 프론트 build:safe · 재시작 · online · dist grep · 에러 로그 새 종류 0
- 결과: 1126 Harold = 커밋 42b44a54(35 파일 · scratch/c164/paths-b.txt) · 테스트계정 스위치 끔 → C164-DDL-5(결과 = 그 항목) → push e6c10867..42b44a54(pre-push 단위 전체 통과) · git pull · 백엔드 · 프론트 build:safe(Harold 「이거까지 했어」 · 세 출력은 받지 못함 · 아래 확인으로 대조) · 적재 0건 한 줄(loading=0) → pm2 restart targetup-backend --update-env(원장 도구가 이 커밋의 추가 줄에서 env 이름 DM_SHORT_LINK_BASE 를 잡아 restart-env 요구 · 그 이름은 앞 판에도 쓰던 것 · .env 변경 0) · 배포 뒤 확인(서버 출력) = HEAD 42b44a54 · dist app.js 「startSpamRewriteWorker」 1 · dist spam-diag.js 「readPlates」 6 · 프론트 dist/index.html 12:27 · online · restarts 2 · uptime 74s · unstable 0 · script path dist/app.js · created at 03:29:16Z(12:29:16) · 12:29:17 「[agency-mail] 이메일 접수 워커 시작」 · 재시작 뒤 에러 로그 = 12:30:18 demo-data 줄 하나(06:34 · 08:04 에도 있던 종류) · .env 의 DM_SHORT_LINK_BASE 줄 수 1(값 출력 0) · 적재 중 0건 · 스위치 켬(1126 Harold 서버 출력 = spam_diag_enabled 인 회사 「주식회사 인비토」 한 곳 · 직원 테스트용 · 테스트계정은 끈 채) · 그때 online · restarts 2 · uptime 11m · unstable 0 · 에러 로그 새 줄 0 · 남은 = C164-S1

### C164-H3 · 한줄로 배포(슈퍼관리자 스위치 설명 글을 배포 B 동작으로 · 프론트만 · DDL 0 · ENV 0 · 백엔드 재시작 없음)
- 카드: C164
- 단계: 한줄로 배포
- 선행: C164-H2 · Codex 3R approve(gpt-6.2-sol · high · 하위 0 · 로그 대조) · 바뀐 시험 · 스탬프 시험 · root-ledger 3 파일 639 통과 · frontend tsc 0 · 커밋(Harold · 3 파일 = scratch/c164/paths-c.txt) · push(pre-push 단위 전체)
- 기대: 회사 상세 「막힌 부분 다시 확인」 설명 글 = ON 「표현을 바꾼 글을 막힌 통신사로 보내 닿는 글을 찾습니다 …」 · OFF 「새 확인 0 · 받기 단추 닫힘」 · 동작 코드 0
- 확인: 서버 HEAD · frontend dist/index.html 시각 · restarts 그대로
- 결과: 1126 Harold 서버 출력 = HEAD 97be7612 · frontend dist/index.html 2026-11-26 15:21 · targetup-backend online · restarts 2(배포 B 뒤 그대로 = 재시작 0) · uptime 2h · unstable 0 · push · pull · 빌드 출력은 받지 못함 · 슈퍼관리자 화면 눈 확인 = 미검증

### C164-S1 · 직원 확인(테스트계정 · 발신번호 1800-8125 · LMS · 폴라초이스 원래 글)
> 1126 Harold = 직원이 「주식회사 인비토」 계정으로 테스트(스위치를 그 회사에 켬) · 지시문은 Harold 가 직원에게 전달(대화 1126) · 그 계정 · 그 발신번호에서 같은 글이 막히는지는 미검증(1125 실측은 테스트계정 · 1800-8125)
- 카드: C164
- 단계: 직원 실측
- 선행: C164-H2 · 스위치 켬
- 기대: 설계서 §14 지시문 S1 아홉 줄(동작 · 볼 결과만)
- 확인: 직원 시트 회신 · 판 행 · 차감 0 · hlj.kr 링크 수 확인 SQL(구현 때 information_schema 확인 뒤 작성)
> ★1126 Harold 「스팸 걸리는 부분 찾아주는 건 아직 해결할 게 남았다고 디버깅이 올라와서 그건 다시 추가 수정해야 하는 걸로 기록」 = 추가 수정 필요(BUGS B-1126-4 · 접수 원문 미수령 = 이 기록에 현상 없음) · 그 디버깅이 이 S1 의 직원 결과인지 미확인 · 추가 수정 배포 뒤 S1 다시

### C165-H1 · 한줄로 배포(재시작 공백 때 대시보드 0 · 프론트만 · 서버 0 · DDL 0 · ENV 0)
- 카드: C165
- 단계: 한줄로 배포
- 선행: Codex 설계 7R · 구현 3R approve · 단위 전체(865 / 14,310) · 커밋 · push · 배포 전 확인 = `grep -rn "error_page" /etc/nginx/`(설계서 §9 · 읽기만)
- 기대: 설계서 docs/2026-11-26-restart-gap-reread-design.md §7 = pull · 프론트 build:safe 만 · **백엔드 재시작 없음**(백엔드 실행 코드 변경 0)
- 확인: 서버 HEAD · frontend dist/index.html 시각 · pm2 restarts 그대로
- 결과: 1126 Harold = 커밋 2871b0cc(7 파일) → push(로컬 origin/main = 2871b0cc · push 출력은 받지 못함) · git pull · 백엔드 · 프론트 build:safe · pm2 reload targetup-backend(Harold 「이거까지 실행함」 · 네 출력은 받지 못함 · 설계서 §7 은 프론트만 · 재시작 없음이었으나 표준 순서대로 백엔드 빌드 · reload 도 실행 · 적재 0 확인 한 줄 없이 단독 reload) · 배포 뒤 확인(서버 출력) = HEAD 2871b0cc 2026-11-26 17:39:46 +0900 · frontend dist/index.html 19:25:58 · 확인 때 적재 중 0건(reload 순간의 적재 수는 출력 없음 = 미검증) · targetup-backend online · restarts 3(C164 뒤 2 → 이번 reload 1) · uptime 칸 없음(pm2 status 표) · nginx 설정 읽기 = 1126 Harold 서버 출력 = `grep -rn "error_page\|proxy_intercept_errors" /etc/nginx/` 0줄(`/etc/nginx/` 아래 설정에 사용자 정의 오류 화면 · 백엔드 실패 가로채기 없음) · 남은 = C165-S1

### C165-S1 · 직원 확인(Harold 가 백엔드를 다시 켤 때 · 테스트계정)
- 카드: C165
- 단계: 직원 실측
- 선행: C165-H1 · 다음 백엔드 재시작
- 기대: 설계서 §6 지시문 세 줄
- 확인: 직원 회신 · 재시작 시각 nginx access.log
> Harold 1126 「실측해야 하는 걸로 기록」 · 판정이 실제 재시작에서 서는지(nginx 기본 오류 화면 = 설계서 §9 출력)는 이 실측으로만 닫힌다 · 1126 19:26 reload 는 직원이 화면을 띄워 둔 상태가 아니라 S1 아님

### C166-DDL-1 · team_bridge_companies(Team 한줄로로 데이터 주기 스위치 · 새 표 · 설계서 = Team 저장소 docs/design.md §9-7) · ★ 배포 앞
- 카드: C166
- 단계: DDL
- 선행: 없음(새 표 하나 · 기존 표 · 칸 변경 0)
- 의미 바꿈: 아니오(새 표 · 옛 코드는 읽지 않는다 · 새 코드는 표가 없으면 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name = 'team_bridge_companies') AS cols, (SELECT count(*) FROM team_bridge_companies) AS rows_n;
- 확인: SET · CREATE TABLE · 4 · 0 한 줄
- 결과: 1127 14:1x Harold 실행 = SET · CREATE TABLE · 4 · 0(C166-H1 「1127 결과」 줄에 적힌 것을 이 칸에 옮김 · 1202)

```sql ddl:C166-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS team_bridge_companies (company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE, enabled boolean NOT NULL DEFAULT true, updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now());
```

> C166-DDL-1 · 배포 앞 · 새 표(companies 에는 FK 하나 · 짧은 잠금은 lock_timeout 3초) · 되돌리기 = 남겨도 무해(Team 다리 라우트만 읽는다)

### C169-DDL-1 · team_produce_attempts(Team 다리 만들기 시도 표 = 끝난 결과의 보관함 · 새 표 · 설계서 = Team 저장소 docs/design.md §23-3 ④) · ★ 배포 앞
- 카드: C169
- 단계: DDL
- 선행: C166-DDL-1(다리 스위치 표 · 이미 운영)
- 의미 바꿈: 아니오(새 표 · 옛 코드는 읽지 않는다 · 새 다리 문은 표가 없으면 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name = 'team_produce_attempts') AS cols, (SELECT count(*) FROM team_produce_attempts) AS rows_n;
- 확인: SET · CREATE TABLE · 14 · 0 한 줄
- 결과: 1130 08:0x Harold 실행(.62 · psql 한 번 · here-document · ON_ERROR_STOP · 원장 블록 글자 그대로 + 확인 SELECT · 커밋 a13892b9 push 뒤 · 서버 pull 앞) = SET · CREATE TABLE · 확인 = cols 14 · rows_n 0(기대와 같음)

```sql ddl:C169-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS team_produce_attempts (attempt_token uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE, kind text NOT NULL CHECK (kind IN ('message', 'dm', 'email', 'sns', 'poster')), user_id uuid NOT NULL, state text NOT NULL CHECK (state IN ('running', 'done', 'failed', 'unknown')), holder uuid NOT NULL, lease_until timestamptz NOT NULL, result jsonb, credits numeric(12, 2) NOT NULL DEFAULT 0, error_code text, error_text text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz);
```

> C169-DDL-1 · 배포 앞 · 새 표(companies 에는 FK 하나 · 짧은 잠금은 lock_timeout 3초) · 되돌리기 = 남겨도 무해(다리 만들기 문만 읽고 쓴다)

### C169-H1 · 한줄로 배포(Team 다리 만들기 문 · 백엔드만 · 백엔드 재시작 1회)
- 카드: C169
- 단계: 한줄로 배포
- 선행: C169-DDL-1 · Codex approve · 단위 전체 · 실 PG · 커밋(Harold · 이 카드 파일만) · push · 그 뒤 Team 저장소 status/OPS.md §18(Team DDL 012 · Team 배포)
- 기대: 새 파일 = utils/team-produce.ts · utils/reply-capture.ts · 고친 파일 = routes/team-bridge.ts(문 넷) · routes/ai.ts · sns.ts · dm.ts · email.ts · event-campaigns.ts · image-studio.ts(처리 함수 이름 붙이기 · ensureEmailAccess 내보냄 · /upload-product 판정 = addStudioSource) · utils/request-context.ts(차감 합) · login-issue.ts(tokenUserType) · upload.ts(같은 함수) · team-bridge.ts(isTeamBridgeEnabled) · image-studio.ts(addStudioSource) · dm/dm-image-upload.ts(dmImageFileOk · storeDmImage) · 프론트 0 · 기존 라우트 응답 0 변화
- 확인: 서버 HEAD · 백엔드 build:safe · 적재 0건 한 줄(C166-H1 과 같은 명령) → pm2 restart targetup-backend --update-env · online · 서버 안 curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3000/internal/team-bridge/v1/produce/quote = 401(키 없음 · 문 있음) · 바깥 주소(키 없이) curl -s -w ' %{http_code}' -X POST https://hanjul.ai/internal/team-bridge/v1/produce/quote | tail -c 80 → 합격 = 403(앱의 루프백 거절) 또는 nginx 응답 · **401 = 실패**(C166-H1 과 같은 까닭) · pm2 로그 [team-produce] 줄 0
- 결과: 1130 08:0x Harold 실행 = 서버 pull 4f5712bc..a13892b9 Fast-forward 20 파일(백엔드 17 + bc7684d3 백업 스크립트 저장소 사본 3 · 크론은 /home/administrator/backups/ 판 그대로) · HEAD a13892b9 → 백엔드 build:safe 08:04:48 시작(verify-dist .js 933 · 두 판 3732 일치 · app.js 67956 bytes) → loading=0 → pm2 restart targetup-backend --update-env(id 4 ✓) · 다른 프로세스 넷 그대로 → 20초 뒤 online · restarts 7 · unstable 0 · uptime 84s · script path dist/app.js · 루프백 POST /internal/team-bridge/v1/produce/quote(키 없음) = 401 · 바깥 https://hanjul.ai 같은 주소 POST = nginx 405 Not Allowed(401 0) · pm2 로그 team-produce 줄 0 = H1 끝.

### C166-ENV-1 · TEAM_BRIDGE_KEY(Team 다리 서비스 키 · targetup 백엔드 .env)
- 카드: C166
- 단계: ENV
- 선행: C166-DDL-1 · 이 단계가 키를 처음 만든다(Team 쪽은 아직 없어도 된다) → 그 뒤 Team 저장소 status/OPS.md §3 의 make-env.sh 가 이 값을 읽어 Team .env 에 넣는다(양쪽 일치 = make-env 출력 「다리 키 = targetup .env 의 값」)
- 의미 바꿈: 아니오(키가 없으면 다리 문이 늘 닫힘 = 401 · 다른 경로 무관)
- 기대: 다리 키를 만드는 유일한 자리(Team 의 make-env.sh 는 읽기만) · 명령(administrator) = bash /home/administrator/targetup-app/packages/backend/scripts/team-bridge-key.sh · 올바른 키(정확히 한 줄 · hex 64자)가 있으면 그대로 · 없으면 만들어 붙임(마지막 줄 개행 보장 · 붙인 뒤 다시 읽어 확인) · 빈 키 · 두 줄 · 읽기 전용 · 파일 없음 = 손대지 않고 멈춤 · 값은 출력하지 않음
- 확인: 출력 끝 = 「✅ [team-bridge-key] 이미 있음(그대로)」 또는 「✅ … 넣음」(❌ 줄이면 멈추고 그 줄을 보냄) · 재시작 = pm2 restart targetup-backend --update-env(적재 0건일 때 · H1 과 함께)

### C166-H1 · 한줄로 배포(Team 한줄로 다리 · 백엔드 + 프론트 · 백엔드 재시작 1회)
- 카드: C166
- 단계: 한줄로 배포
- 선행: C166-DDL-1 · C166-ENV-1 · Codex approve · 단위 전체 · 실 PG · 커밋(Harold · 이 카드 파일만) · push
- 기대: 새 파일 = utils/team-bridge.ts · routes/team-bridge.ts · components/admin/TeamBridgeSwitch.tsx · scripts/team-bridge-key.sh · 고친 파일 = app.ts(등록 줄 셋) · CompaniesTab.tsx(표 · 단추 · 창) · 보호 파일 다섯 0줄 · 기존 라우트 동작 0 변화
- 확인: 서버 HEAD · 백엔드 · 프론트 build:safe · 적재 0건 한 줄 → pm2 restart targetup-backend --update-env · online · 서버 안 curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/internal/team-bridge/v1/companies = 401(키 없음) · 같은 주소에 .env 의 키를 실어 = 200(값은 출력하지 않는 명령 · Team OPS 와 같은 키) · 바깥 주소(키 없이) curl -s -w ' %{http_code}' https://hanjul.ai/internal/team-bridge/v1/companies | tail -c 80 → 합격 = 403(앱의 루프백 거절) 또는 nginx 응답(404 · HTML 첫 화면) · **401 = 실패**(바깥 요청이 루프백 판정을 지나 키 검사까지 왔다는 뜻 · Codex C166 2R #2) · 슈퍼관리자 회사 목록 「Team 켜기」 단추

- 1127 결과: DDL-1 = SET · CREATE TABLE · 4 · 0(14:1x) · 커밋 178cb853 push(pre-push 통과) · 서버 pull 2871b0cc..178cb853 · ENV-1 「넣음」 · 백엔드 build:safe(verify-dist 930 · 두 판 3720 일치) · 프론트 build:safe · loading=0 → pm2 restart targetup-backend --update-env · 20초 뒤 online · restarts 4 그대로 · unstable 0 · 루프백 키 없이 401 · 키로 {"companies":[]} 200 · 바깥(로컬에서 hanjul.ai · sys.hanjullo.com 같은 경로) = 첫 화면 HTML 200 · app.hanjul.ai 404 · 401 0건 = H1 끝.

### C166-S1 · 인비토 자사 Team 켜기 → Team 운영 대시보드에서 업체 열기(배포 뒤 · Harold)
- 카드: C166
- 단계: 배포 뒤
- 선행: C166-H1 · Team 가 배포(Team 저장소 status/OPS.md)
- 기대: 슈퍼관리자 주식회사 인비토 「Team 켜기」 → team.hanjullo.com 관리 · 업체 열기 창에 인비토가 보인다 → 열기 · 담당 배정
- 확인: 화면 · Team 서버 로그 [bridge] 줄 0
- 1127 결과: 켜기 전 Team 업체 열기 창 = 「열 수 있는 회사가 없어요」(team_bridge_companies 0행 · [bridge] 오류 0) → 인비토 Team 켜기 뒤 = Team 에서 인비토 열림 · 담당 임은지 · 「업체를 열었어요」 = S1 끝.

### C167-H1 · 한줄로 배포(오류접수 셋 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C167
- 단계: 한줄로 배포
- 선행: Codex 설계 B 2R · A 3R · C 5R · 구현 B 1R · A 3R · C(설계서 §11) approve · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold · 이 세션 파일 + C168 세션 문서 · 목록 = 마무리 보고) · push
- 기대: 설계서 셋 §배포 = pull → 백엔드 build:safe → **적재 0 확인 뒤** pm2 reload(백엔드 먼저 = 한줄로 묻기 /ask/segments opt080 · 대행 판정 · 링크 새 주소) → 프론트 build:safe(옛 서버 응답 = 080 「번호 확인 중」 · 배포 창 몇 초)
- 확인: 서버 HEAD · pm2 online · 프론트 dist/index.html 시각 · 대행 링크 /api/agency-approve/info 200(아무 유효 토큰 없음 = 404 그대로)
- 결과: 1127 = 서버 HEAD 4f5712bc(git rev-parse · pull 출력은 받지 못함) · 백엔드 build:safe 18:50:48 시작(verify-dist 931 · 두 판 3724 일치 · app.js 67956 bytes) · loading=0 → pm2 reload(id 4 ✓) · 기동 줄 18:58:17 · 프론트 build:safe(lazy 청크 58 실존 · 비literal 0 · index.html 19:58:08) · pm2 online · restarts 6 · unstable 0 · uptime 62m · script path dist/app.js · dist grep agency-send-change 5 · agency-spam-diag 4 · agency-send-actions 3 · agency-send-workbook 1 · ai-line 3 · agency-approve 3 · POST /api/agency-approve/spam-override(토큰 없음) = 「유효하지 않거나 만료된 주소입니다.」(새 입구 · 없는 입구 문구와 다름) · 에러 로그 reload 뒤 새 줄 = 기동 합성 데이터 안내 한 줄뿐

### C167-S1 · 직원 확인(테스트계정 · 직원 휴대폰 · 세 지시문)
- 카드: C167
- 단계: 직원 실측
- 선행: C167-H1
- 기대: 대조판(1127 배포 뒤 · 화면 소스 글자) S1-B = docs/2026-11-27-c167-agency-mms-image-share-design.md §7-1 · S1-A = docs/2026-11-27-c167-ad-preview-ct-design.md §7-1 · S1-C = docs/2026-11-27-c167-agency-spam-choice-design.md §8-1 · 1127 Harold 전달
- 확인: 직원 회신(맞음 / 다름 · 캡처)
- 결과: (회신 뒤 적음)

### C168-H1 · 한줄로 배포(템플릿 목록 · 결과 입구 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C168
- 단계: 한줄로 배포
- 선행: Codex 설계 7R · 구현 3R approve · 단위 전체 · 실 PG 전체(도장) · 커밋 37bd34cc · push
- 의미 바꿈: 아니오(입구 둘 추가 · 비토 일꾼이 켜지기 전까지 부르는 쪽 0 · 기존 발신번호 거울 입구 무변경)
- 기대: 백엔드 build:safe · 적재 0 한 줄 → pm2 reload · online · 새 입구 루프백 403
- 확인: 서버 HEAD · verify-dist · pm2 describe · curl 127.0.0.1:3000/api/bito-sync/kakao-templates = 403 · sender-numbers = 403
- 결과: 1127 = pull 6d781a80..37bd34cc(Fast-forward · 10 파일 · c021e006 함께) · build:safe 16:37(verify-dist 931 · 두 판 3724 일치) · 프론트 변경 0 · loading=0 → pm2 reload 16:39 · online · uptime 15s · restarts 5 · unstable 0 · dist grep 5 · kakao-templates=403 · sender-numbers=403 · 에러 로그 새 줄 = 확인 curl 의 403 둘뿐

### C168-GW1 · 비토 관리 API 배포(일꾼 · 등록부 CT · server.js · 비토 d26a4e7 · 스위치 전 = 일꾼 꺼짐)
- 카드: C168
- 단계: 비토 배포(비토 저장소 status/DEPLOY-RUNBOOK.md §3-1-b)
- 선행: C168-H1 · 비토 커밋 d26a4e7 push(616f53a..d26a4e7)
- 의미 바꿈: 아니오(스위치 없음 = 일꾼 start 안 함)
- 기대: 서버 server.js · 등록부 CT 가 616f53a 판과 같음 확인 → 등록부 CT 교체 → 일꾼 --create → server.js 교체 · GW_DEPLOY_OK × 3
- 확인: 새 PID 오류 줄 0 · [hanjul-template-sync] 0줄 · health ok
- 결과: 1127 = SAME_AS_616f53a 둘 · WORKER_ABSENT · ALL_HASH_OK · GW_DEPLOY_OK 16:43:22 · 16:43:25(신규) · 16:43:27 · 새 PID 298695 error_lines 0 · template_sync_lines 0 · health ok · API_UPLOAD_CLEAN

### C168-ENV-1 · 비토 스위치(HANJUL_TEMPLATE_SYNC_ENABLED · dryrun → true)
- 카드: C168
- 단계: ENV
- 선행: C168-GW1 · 배포 전 비교(설계서 §5 · 켜는 조건 = 경보 대상 0 · 프로필 없음 0 · 섞인 계정 0)
- 의미 바꿈: 예(60초마다 V 회사 승인 템플릿을 등록부에 넣기만 · 등록부 있는 계정 = 베네통 하나)
- 기대: drop-in /etc/systemd/system/bito-admin-api.service.d/zz-hanjul-template-sync.conf · dryrun 첫 회차 = 계정 51 same=98 → true
- 확인: 비토 로그 · 한줄로 nginx GET · POST results 200 · auto_rows
- 결과: 1127 = dryrun 16:44 「(미리보기) 계정=51 … V=V0015 결과 수 same=98」 · V0006 agent_inactive · 그 밖 0 → true 16:45 · 75초 두 회차 = V0006 줄 하나 · 보내기 실패 0 · auto_rows 0 · 한줄로 nginx GET 200(69,511B) · POST results 200 16B 16:45:39 · 16:46:39

### C168-S1 · 첫 자동 넣기 확인 + 전환 날 키 없는 알림톡(배포 뒤 · Harold)
- 카드: C168
- 단계: 배포 뒤
- 선행: C168-ENV-1 · 베네통 새 승인 템플릿 · 12/2 전환
- 기대: 새 승인 템플릿 → 60초 안 비토 로그 「넣음 계정=51 코드=…」 · 한줄로 로그 「비토 등록부 자동 연결 1건」 · created_by hanjul-template-sync:<베네통 회사 id> · audit HANJUL_TEMPLATE_SYNC_INSERT 1 · 12/2 전환 시험에 그 코드로 키 없는 알림톡 1건 1800
- 확인: 비토 journalctl [hanjul-template-sync] · kakao_template_map created_by · 한줄로 pm2 out log · 전환 날 고객 행 STATUS_CODE

### C170-H1 · 한줄로 배포(그룹웨어 오류접수 넷 · 백엔드 + 프론트 · DDL 0 · ENV 0 · 1단계 = 알림톡 발송 판정 지금과 같음)
- 카드: C170
- 단계: 한줄로 배포
- 선행: Codex 설계 11R · 구현 5R approve(1201 · gpt-6.2-sol · high · 하위 0 로그 대조) · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold · 경로 = scratch/c170/paths.txt · ROOT-LEDGER = scratch/c170/rootledger.patch(git apply --cached · 이 카드 줄 다섯만) · 문안 = scratch/c170/msg.txt · tp-push 는 쓰지 않는다) · push
- 의미 바꿈: 아니오(설계서 §6 1단계 = 휴면 · 차단 · 중지 발송 막음 0 · 날짜축 회차 번호 칸 없음 = 옛 적재 그대로 · 화면 = 지도 카드 날짜 · 행 더보기 메뉴 · 장면 힌트 칸)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend → 프론트 build:safe
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · uptime · 화면 셋(여정 지도 카드 기준일 · 발송일 글자 · 콘솔 행 「⋯」 메뉴 · 이미지 스튜디오 장면 힌트 칸)
- 결과: 1202 push a13892b9..f64d652c(pre-push 통과) · 서버 pull Fast-forward 57 files · HEAD f64d652c · 13:08 백엔드 build:safe [verify-dist] 통과(.js 935 · 두 판 3740 일치) · loading=0 → pm2 reload targetup-backend 성공 · 13:22 프론트 build:safe 성공(lazy 58 실존 · 비literal 0 · FloatingMenu · KakaoStateChip 청크) · pm2 5개 online · targetup-backend ↺1(reload 한 번) · 화면 셋 = 확인 전

### C170-DDL-1 · kakao_templates 카카오 쪽 상태 칸 셋(설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md §5 · §3-B) · ★ 배포 뒤
- 카드: C170
- 단계: DDL
- 선행: C170-H1(순서를 바꾸면 안 된다 = 옛 배포본에서 칸이 채워지면 옛 판정(R · S · D 막음)이 살아난다 · 설계서 §6) · 적재 0
- 의미 바꿈: 아니오(빈 칸 셋 · 새 코드 1단계 판정 = 전부 보냄 · 칸이 채워지면 화면 칩 · 고르는 창 경고만)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'kakao_templates' AND column_name IN ('imc_template_status', 'imc_dormant_yn', 'imc_block_yn') ORDER BY 1;
- 확인: 3줄(imc_block_yn character · imc_dormant_yn character · imc_template_status character varying)
- 결과: 1202 C170-H1 뒤 · loading=0 · SET · ALTER TABLE · 확인 3줄(imc_block_yn character · imc_dormant_yn character · imc_template_status character varying)

> C170-RB-1(되돌리기 · 새 코드를 내린 뒤에만) = ALTER TABLE kakao_templates DROP COLUMN IF EXISTS imc_template_status, DROP COLUMN IF EXISTS imc_dormant_yn, DROP COLUMN IF EXISTS imc_block_yn; (칸을 남긴 채 옛 코드로 내리면 옛 판정의 R · S · D 막음이 살아난다 · 설계서 §6)

```sql ddl:C170-DDL-1
SET lock_timeout = '3s';
ALTER TABLE kakao_templates ADD COLUMN IF NOT EXISTS imc_template_status varchar(10), ADD COLUMN IF NOT EXISTS imc_dormant_yn char(1), ADD COLUMN IF NOT EXISTS imc_block_yn char(1);
```

### C170-DDL-2 · 날짜축 여정 회차 번호 칸 둘(설계서 §3-A2 · §5) · ★ 배포 뒤
- 카드: C170
- 단계: DDL
- 선행: C170-H1 · 적재 0 · DDL 직전 SHOW server_version(상수 기본값 칸 더하기 = PG 11 이후 표 다시 쓰기 0 · 저장소 compose = postgres:15)
- 의미 바꿈: 예(칸 생긴 뒤 = 겹친 다음 회차 칸도 그날 적재 · 표식에 회차 번호 · 기준일 · D-N 고침의 다시 나감 확인이 회차 번호로 · 칸 없음 = 옛 동작)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE (table_name = 'journeys' AND column_name = 'anchor_cycle_seq') OR (table_name = 'journey_anchor_dispatch' AND column_name = 'anchor_cycle') ORDER BY 1;
- 확인: 2줄(journey_anchor_dispatch.anchor_cycle integer YES · journeys.anchor_cycle_seq integer NO 0)
- 결과: 1202 C170-DDL-1 뒤 · loading=0 · server_version_num 150015 · SET · ALTER TABLE 둘 · 확인 2줄(journey_anchor_dispatch.anchor_cycle integer YES 기본값 없음 · journeys.anchor_cycle_seq integer NO 0)

> C170-DDL-2 · 되돌리기 = 남겨도 무해(옛 코드는 두 칸을 읽지 않는다 · 옛 적재 문장은 anchor_cycle 을 비워 두고 · anchor_cycle_seq 는 기본값 0)

```sql ddl:C170-DDL-2
SET lock_timeout = '3s';
ALTER TABLE journeys ADD COLUMN IF NOT EXISTS anchor_cycle_seq integer NOT NULL DEFAULT 0;
ALTER TABLE journey_anchor_dispatch ADD COLUMN IF NOT EXISTS anchor_cycle integer;
```

### C170-H2 · 백엔드 재시작(C170-DDL-1 · DDL-2 뒤 · 칸 없음 기억 최대 6시간 · 칸 목록 캐시를 비움)
- 카드: C170
- 단계: 한줄로 배포
- 선행: C170-DDL-1 · C170-DDL-2 결과
- 의미 바꿈: 예(두 칸 묶음을 새 코드가 쓰기 시작)
- 기대: OPS §2-2 5번 적재 0 한 줄 → pm2 reload targetup-backend → online
- 확인: pm2 online · uptime · 30분 뒤 SELECT count(*) AS total, count(imc_template_status) AS filled FROM kakao_templates; = filled 가 0 보다 큼(30분 동기화가 칸을 채움)
- 결과: 1202 C170-DDL-2 뒤 · loading=0 → pm2 reload targetup-backend 성공 · online · 13:26:53 동기화 워커 시작(첫 회차 = 부팅 60초 뒤 · kakao-template-sync-worker.ts:21 · 「30분 뒤」 아님) · 첫 회차 뒤 분포 = 전체 4716 · 상태 칸 채움 4637(A·휴면Y 1536 · A·N·N 1428 · R·휴면Y 1230 · R·N·N 439 · A·차단Y 4) · 상태 빈 값·N·N 41 · 셋 다 빈 칸 38(IMC 매칭 없음) · S · D 0

### C170-M1 · 실측(설계서 §5 M-1 · C170-H2 첫 30분 동기화 뒤) → 설계서 §8-1 결정(휴면 · 차단 · 중지 · 대기(R) 발송 막기)
- 카드: C170
- 단계: 실측
- 선행: C170-H2
- 기대: 휴면 · 차단 · 중지 · 대기(R) 템플릿 수 → 그 템플릿 · 휴면 · 차단 발신프로필로 최근 보낸 알림톡 결과 코드(7300 포함) · 대체발송 여부 · R 템플릿 첫 발송 결과(라인그룹은 그때 Harold 께 질의)
- 확인: SQL 출력
- 결과: (1/2 템플릿 수 · 1202 C170-H2 첫 회차 뒤) 휴면 2766(A 1536 · R 1230) · 대기 R 1669(휴면 겹침 1230 포함) · 차단 4(A) · 중지 S 0 · D 0 · 상태 빈 값 41 · 매칭 없음 38 / (2/2 결과 코드 · 대체발송 = 라인그룹 질의 뒤)

### C170-S1 · 직원 확인(설계서 §7 시트 넷 · 테스트계정 · 직원 본인 휴대폰)
- 카드: C170
- 단계: 직원 실측
- 선행: C170-H1(시트 B 상태 칩은 C170-H2 뒤)
- 기대: 시트 A 날짜 여정(임은지) · B 알림톡 상태(박성용) · C 장면 힌트(남지현) · D 더보기 메뉴(박성용)
- 확인: 직원 회신(맞음 / 다름 · 캡처)
- 결과: 1202 Harold 확인 = 시트 B 1번 꼴(슈퍼관리자 「발송 관리」 → 「템플릿 관리」 휴면 칩 보임) · 그 밖은 Harold 「애들한테 체크하라고」 = 직원 회신 대기

### C171-H1 · 한줄로 배포(Team 승계 로그인 다리 문 넷 · 고객사 로그인 관문 CT · 백엔드만 · DDL 0 · ENV 0)
- 카드: C171
- 단계: 한줄로 배포
- 선행: Codex 구현 4R approve(1202 · gpt-6.2-sol · high · 하위 0 로그 대조) · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold · 경로 = scratch/c171/paths.txt · 문안 = scratch/c171/msg.txt · tp-push 는 쓰지 않는다) · push · 그 뒤 Team 저장소 status/OPS.md §19(Team DDL 013 · Team 배포) · 같은 push · 빌드 · 재시작에 함께 실림 = 신사에그 세션 커밋 40e51fa1(임시 공개 페이지) · c7b8acba(시연 프로필 · 둘 다 DDL 0 · 배포 뒤 단계는 그 세션 · Harold 1202 「함께 한 번에」)
- 의미 바꿈: 아니오(hanjul.ai 로그인 판정 = CT utils/customer-login.ts 로 글자 그대로 옮김 · 회귀 실 PG 시험 customer-login-regression-1202 · 다리 로그인 문 = Team 새 판이 부르기 전까지 부르는 쪽 0 · 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄(재시작 자리 = 원장 계산이 요구하는 꼴) · 프론트 0
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · uptime · dist grep enterTeamLogin · 루프백 POST /internal/team-bridge/v1/auth/verify(키 없음) = 401(옛 판 = 404) · 바깥 https://hanjul.ai 같은 주소 POST = nginx 응답(405 · 403 · HTML) · **401 = 실패**(C166-H1 과 같은 까닭) · 에러 로그 재시작 뒤 새 줄 · hanjul.ai 로그인 한 번(Harold)
- 결과: 1202 Harold 서버 출력 = push f64d652c..fe6308e3(pre-push 통과 · 신사에그 40e51fa1 · c7b8acba 함께) · 서버 pull Fast-forward 37 files · 23:47 백엔드 build:safe [verify-dist] 통과(.js 938 · 두 판 3752 일치 · app.js 68492 bytes) · loading=0 → pm2 restart targetup-backend --update-env(id 4 ✓ · 새 PID 1508967 · 다른 프로세스 넷 그대로) · 53초 뒤 online · restarts 3 · unstable 0 · script path dist/app.js · HEAD fe6308e3 · dist routes/team-bridge.js enterTeamLogin 2 · 루프백 verify 401 · 바깥 hanjul.ai verify 405(401 0) · 에러 로그 재시작 뒤 새 줄 0(마지막 21:28 Woo Sync) · hanjul.ai 로그인 화면 = Harold 「로그인 됨」 = H1 끝

### C172-DDL-1 · Team 안내 문자 상한 표 team_notice_sends(설계서 team-hanjullo docs/design.md §25-5 D5 · §25-6) · 배포 앞
- 카드: C172
- 단계: DDL
- 선행: 없음(새 표 · 옛 코드는 이 표를 읽지 않는다)
- 의미 바꿈: 아니오(새 표 하나 · 다리 문 /v1/notice 만 쓴다 · 표가 없을 때 그 문 = 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'team_notice_sends' ORDER BY ordinal_position;
- 확인: 4줄(id uuid NO · audience character varying NO · phone_hash character NO · created_at timestamp with time zone NO)
- 결과: 1203 23:0x Harold 서버 실행(C172-DDL-2 · C173-DDL-1 과 한 명령 · ON_ERROR_STOP) = SET · CREATE TABLE · CREATE INDEX ×2 · 칸 수 team_notice_sends 4

> C172-DDL-1 · 되돌리기 = 새 코드를 내린 뒤 DROP TABLE IF EXISTS team_notice_sends; (남겨도 무해 · 옛 코드는 읽지 않는다)

```sql ddl:C172-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS team_notice_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience varchar(10) NOT NULL CHECK (audience IN ('staff', 'member', 'invite', 'urgent')),
  phone_hash char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_notice_sends_created_idx ON team_notice_sends (created_at);
CREATE INDEX IF NOT EXISTS team_notice_sends_phone_idx ON team_notice_sends (phone_hash, created_at);
```

### C172-DDL-2 · 이메일 이번 발송 시도의 기준 시각 칸 email_campaigns.send_base_at(Team 캠페인 목록 문의 보낸 시각 · Codex 3R) · 배포 앞
- 카드: C172
- 단계: DDL
- 선행: 없음(빈 칸 하나 · 옛 코드는 이 칸을 읽지도 쓰지도 않는다 · 새 코드는 칸이 없으면 보내는 중으로 바꾸는 UPDATE 넷이 이 칸을 빼고 종전 문장으로 쓴다)
- 의미 바꿈: 아니오(보내는 중으로 바뀌는 순간 = 즉시 · 다시 보내기 · 예약 선점 · 플래너 길 발송 엔진이 이번 시도의 기준 시각 = 예약 도래면 예약 시각 · 그 밖 = 그때 를 적는다 · 이메일 화면 · 발송 동작 0)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'email_campaigns' AND column_name = 'send_base_at';
- 확인: 1줄(send_base_at timestamp with time zone YES)
- 결과: 1203 23:0x Harold 서버 실행(C172-DDL-1 과 한 명령) = ALTER TABLE · send_base_at | timestamp with time zone | YES | (기본값 없음)

> C172-DDL-2 · 되돌리기 = 새 코드를 내린 뒤 ALTER TABLE email_campaigns DROP COLUMN IF EXISTS send_base_at; (남겨도 무해 · 옛 코드는 읽지 않는다)

```sql ddl:C172-DDL-2
SET lock_timeout = '3s';
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS send_base_at timestamptz;
```

### C172-H1 · 한줄로 배포(Team 묶음 2 다리 문 · 백엔드 + 프론트 · ENV 1)
- 카드: C172
- 단계: 한줄로 배포
- 선행: C172-DDL-1 결과 · C172-DDL-2 결과 · Codex approve · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold) · push
- 의미 바꿈: 아니오(새 다리 문 · 새 CT · 공개 청구서 주소 식을 함수 하나로 옮김(같은 글자) · 클릭 합계 함수가 새 링크 수 함수를 거침(같은 값) · 슈퍼관리자 추가 항목 창에 라벨 채우는 단추 하나 · 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → .env 에 TEAM_CLIENT_ORIGIN=https://team.hanjul.ai → 적재 0 한 줄 → pm2 restart targetup-backend --update-env → 프론트 build:safe
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · uptime · 루프백 POST /internal/team-bridge/v1/notice(키 없음) = 401(옛 판 = 404) · 에러 로그 재시작 뒤 새 줄 · 그 뒤 Team 저장소 status/OPS.md §20
- 결과: 1204 07:3x ~ 07:4x Harold 서버 실행(C173-H1 · C175 · 여미지 F 와 한 번 · Harold 「같이 실어」) = 커밋 254bfb21(이 카드 · C173) · fc4418d0(여미지 F) · d8ab02ab(C175) · push 82419526..d8ab02ab(pre-push 통과 · 7864975e 문서 함께) · 1203 23:12 첫 push 는 pre-push 실패 4건(1203 디버깅 세션 C175 수정 중 · 이 카드 0)으로 막혀 그 세션 초록 뒤 다시 · 서버 pull Fast-forward 100 파일 · package.json 0 → npm install 건너뜀 · 백엔드 build:safe 07:39 [verify-dist] 통과(.js 948 · 두 판 3792 일치 · app.js 69325 bytes) · 프론트 build:safe 성공(lazy 청크 60 실존) · .env TEAM_CLIENT_ORIGIN=https://team.hanjul.ai 1줄 · loading=0 → pm2 restart targetup-backend --update-env(id 4 ✓ · 다른 프로세스 넷 restarts 0 그대로) · 3분 뒤 online · restarts 1 · unstable 0 · script path dist/app.js · HEAD d8ab02ab · dist/app.js team-proxy 3 · 루프백 notice 401 · 바깥 https://hanjul.ai 같은 주소 POST 405(401 0) · 에러 로그 재시작 뒤 새 줄 = [demo-data] 안내 1줄(07:46:55 · 같은 글 06:12 에도 있음 · 배포 무관) = H1 끝 · 66 동기화 = 정지 중이라 안 함

### C173-DDL-1 · Team 대리 접속 허가 · 넘긴 것 표 + 회사별 한줄로AI 화면 로그인 칸(설계서 team-hanjullo docs/design.md §25-3 ⑩ · §25-5 B) · 배포 앞
- 카드: C173
- 단계: DDL
- 선행: 없음(새 표 둘 · 다리 표에 기본값 true 칸 하나 · 옛 코드는 셋 다 읽지 않는다)
- 의미 바꿈: 아니오(team_bridge_companies.hanjul_web 기본 true = 모든 회사 지금처럼 hanjul.ai 로그인 · 새 표 = 대리 문과 다리 캠페인 목록(/v1/campaigns 의 대신 작업 발송 표지 · Team 집행 잇기 후보)만 읽음 · 표가 없을 때 그 문들 = 503 DB_MIGRATION_PENDING = C173-H1 보다 먼저 · 칸이 없을 때 로그인 관문 = 지금 그대로)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, count(*) FROM information_schema.columns WHERE table_name IN ('team_proxy_grants', 'team_proxy_items') GROUP BY 1 ORDER BY 1; 와 SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'team_bridge_companies' AND column_name = 'hanjul_web';
- 확인: team_proxy_grants 24 · team_proxy_items 7 · hanjul_web boolean NO true
- 결과: 1203 23:0x Harold 서버 실행(C172-DDL-1 · 2 와 한 명령) = CREATE TABLE ×2 · CREATE INDEX ×3 · ALTER(source_key NOTICE = CREATE TABLE 에 이미 있어 건너뜀) · ALTER(hanjul_web) · team_proxy_grants 24 · team_proxy_items 7 · hanjul_web | boolean | NO | true

> C173-DDL-1 · 되돌리기 = 새 코드를 내린 뒤 DROP TABLE IF EXISTS team_proxy_items; DROP TABLE IF EXISTS team_proxy_grants; ALTER TABLE team_bridge_companies DROP COLUMN IF EXISTS hanjul_web; (남겨도 무해 · 옛 코드는 읽지 않는다)

```sql ddl:C173-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS team_proxy_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  admin_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_staff_id uuid NOT NULL,
  team_staff_name varchar(40) NOT NULL,
  team_version_id uuid NOT NULL,
  channel varchar(20) NOT NULL,
  confirmed jsonb NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  extended boolean NOT NULL DEFAULT false,
  entry_code_hash char(64) NOT NULL UNIQUE,
  entry_ip varchar(64) NOT NULL,
  entry_used_at timestamptz,
  session_id uuid,
  send_state varchar(10) NOT NULL DEFAULT 'none' CHECK (send_state IN ('none', 'running', 'sent')),
  send_claimed_at timestamptz,
  send_claim_id uuid UNIQUE,
  send_claim_boot text,
  send_door varchar(80),
  send_ended_at timestamptz,
  closed_at timestamptz,
  closed_reason varchar(10) CHECK (closed_reason IN ('sent', 'expired', 'closed', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_proxy_grants_version_idx ON team_proxy_grants (company_id, team_version_id);
CREATE TABLE IF NOT EXISTS team_proxy_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id uuid NOT NULL REFERENCES team_proxy_grants(id) ON DELETE CASCADE,
  kind varchar(10) NOT NULL CHECK (kind IN ('asset', 'dbfile', 'send')),
  ref_type varchar(10) CHECK (ref_type IN ('campaign', 'email', 'dm')),
  ref text,
  source_key varchar(80),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_proxy_items_grant_idx ON team_proxy_items (grant_id, kind);
ALTER TABLE team_proxy_items ADD COLUMN IF NOT EXISTS source_key varchar(80);
CREATE UNIQUE INDEX IF NOT EXISTS team_proxy_items_source_key ON team_proxy_items (grant_id, source_key) WHERE source_key IS NOT NULL;
ALTER TABLE team_bridge_companies ADD COLUMN IF NOT EXISTS hanjul_web boolean NOT NULL DEFAULT true;
```

### C173-H1 · 한줄로 배포(Team 묶음 4 대리 접속 · 백엔드 + 프론트 · ENV 0)
- 카드: C173
- 단계: 한줄로 배포
- 선행: C172-H1 끝 · C173-DDL-1 결과 · Codex approve · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold) · push
- 의미 바꿈: 아니오(새 다리 문 · 대리 입장 · 상태 · 끝내기 문 · 대신 작업 띠 · 입장 · 끝 화면(공개 경로 둘) · 대리 세션의 막는 문 판정 · hanjul_web 기본 true = 모든 회사 지금처럼 hanjul.ai 로그인 · 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 → pm2 restart targetup-backend → 프론트 build:safe
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · uptime · 루프백 GET /api/auth/team-proxy/state(토큰 없음) = 401(옛 판 = 404) · 에러 로그 재시작 뒤 새 줄 · 그 뒤 Team 저장소 status/OPS.md §23
- 결과: 1204 07:4x C172-H1 과 한 번(같은 빌드 · 같은 재시작 · 결과 줄 = C172-H1) · 루프백 GET /api/auth/team-proxy/state 401 · dist/app.js team-proxy 3 = H1 끝 · Team 쪽 = 커밋 baf6df3 · 배포 끝 1204 08:07(판 20261204-080656-baf6df32 · Team 저장소 status/DEPLOY-LEDGER.md T13 결과 줄) · 남은 = Team OPS §20-4 · §22-6 · §23-3 화면 · §23-4 실측 1건

### C174-DDL-1 · 맞춤 제안 주소 열람 「본 쪽」 칸 public_page_visits.max_slide(설계서 docs/2026-12-03-pitch-template-design.md §10) · 배포 앞
- 카드: C174
- 단계: DDL
- 선행: 없음(빈 칸 하나 · 옛 코드는 이 칸을 읽지도 쓰지도 않는다 · 새 코드는 제안 페이지 신호 · 상세이력에서만 쓰고 JBN 신호 · 화면 SQL 에는 이 칸이 없다)
- 의미 바꿈: 아니오(JBN 방문 기록 0 변화 · 칸이 없을 때 새 코드 = 제안 페이지 머문 시간 신호와 상세이력 창만 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'public_page_visits' AND column_name = 'max_slide';
- 확인: 1줄(max_slide smallint YES)
- 결과: 1203 밤 실행(Harold · .62) = SET · ALTER TABLE · information_schema 1줄 max_slide | smallint | YES

> C174-DDL-1 · 되돌리기 = 새 코드를 내린 뒤 ALTER TABLE public_page_visits DROP COLUMN IF EXISTS max_slide; (남겨도 무해 · 옛 코드는 읽지 않는다)

```sql ddl:C174-DDL-1
SET lock_timeout = '3s';
ALTER TABLE public_page_visits ADD COLUMN IF NOT EXISTS max_slide smallint;
```

### C174-H1 · 한줄로 배포(맞춤 제안 주소 정제 = 문안 · 사진 색감에 맞는 포스터 틀 · 실제 메일함 · 열람 상세이력 · 백엔드 + 프론트 · ENV 0)
- 카드: C174
- 단계: 한줄로 배포
- 선행: C174-DDL-1 결과 · Codex approve · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold) · push
- 의미 바꿈: 아니오(제안 페이지 새 발급본에 열람 신호 · 공개 응답 정책 connect-src 'self' 하나 더 · 상세이력 = 감시 기록 권한만 · JBN 방문 기록 표를 공용 부품으로 옮김(같은 모양) · AI 영업 포스터 고르기 · 브랜드 색 0 변화 · 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 → pm2 restart targetup-backend → 프론트 build:safe
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · uptime · 에러 로그 재시작 뒤 새 줄 · 그 뒤 C174-S1
- 결과: 1203 22:17 ~ 22:2x 배포(Harold · .62) = push ef50a1f7..82419526 → pull HEAD 82419526 → 백엔드 build:safe([verify-dist] 통과 · .js 941 · 두 판 3764 파일 일치 · 빌드 성공) → 프론트 build:safe(빌드 성공) → loading=0 → pm2 restart targetup-backend --update-env(원장 계산 restart-env · 새 env 이름 0) → online · uptime 3m · restarts 6 · unstable 0 · 에러 로그 재시작 뒤 새 줄 = [demo-data] 7일 창 밖 안내 한 줄(20:36 에도 같은 줄 · 평소 줄)뿐 · 남은 = C174-S1

### C174-S1 · 실측(새 주소 하나 · 열람 기록 · 상세이력)
- 카드: C174
- 단계: 사후
- 선행: C174-H1
- 기대: 맞춤 제안 주소에서 새 주소 하나 발급 → 다른 기기로 열어 몇 쪽 넘김 → 「만든 주소」 그 줄 「상세이력」(ceo) = 방문 1 · 머문 시간 · 본 쪽 · IP · 기기 / suran 화면 = 「상세이력」 단추 없음
- 확인: 화면(Harold) · 서버 셸 한 줄 docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT page, count(*), max(max_slide), round(avg(visible_seconds)) FROM public_page_visits WHERE page LIKE 'pitch-%' GROUP BY 1;"
- 결과:

### C175-H1 · 한줄로 배포(그룹웨어 알림톡 오류접수 넷 · 백엔드 + 프론트 · DDL 1 · ENV 0) · 실린 곳 = C172-H1(같은 배포)
- 카드: C175
- 단계: 한줄로 배포
- 선행: C175-DDL-1 결과 · C175-M1 · C175-P1 · Codex 구현 5R approve(1203 · gpt-6.2-sol · high · 하위 0 로그 대조) · 단위 전체 890 / 14,786 · 실 PG 전체 134 / 1,252(스탬프) · 커밋 d8ab02ab(Harold)
- 의미 바꿈: 예(알림톡 실패 뒤 대체 문자 셋째 모양 = 대체 줄로 셈 · 고객사 발송통계 요약 = 시도 합(D1) · 발신프로필 동기화 글자 A = 정상(CDP 채널 표시 · 플래너 판정 · 플래너 알림톡 운영 대상 0 = P-1) · 상태 칩 한글 · 알림톡 템플릿 목록 · 엑셀 순서 = 등록일시 · 관리 칸 hover 불투명)
- 기대: C172-H1 순서 그대로(DDL-1 먼저 → pull → 백엔드 build:safe → 적재 0 → restart --update-env → 프론트 build:safe)
- 확인: C172-H1 결과(HEAD · verify-dist · online) · 그 뒤 C175-S1
- 결과: 1204 07:3x ~ 07:4x C172-H1 · C173-H1 · C175-F-H1 과 한 번(Harold 「같이 실어」) · HEAD d8ab02ab · online · unstable 0 · 재시작 뒤 새 오류 줄 0([demo-data] 안내 한 줄 = 06:12 에도 있던 것)

### C175-DDL-1 · kakao_sender_profiles.imc_channel_status(설계서 docs/2026-12-03-c175-alimtalk-four-tickets-design.md §5) · 배포 앞
- 카드: C175
- 단계: DDL
- 기대: SET lock_timeout = '3s'; ALTER TABLE kakao_sender_profiles ADD COLUMN IF NOT EXISTS imc_channel_status varchar(10);
- 결과: 1204 Harold 출력 = imc_channel_status | character varying | YES

### C175-M1 · 새 청구 SQL 실 MySQL(설계서 §5 M-1) · 배포 앞
- 카드: C175
- 결과: 1204 Harold 출력 = (K · K) 1197 · 1196 · 1 · 0 / (KL · K) 104 · 34 · 70 · 0(2026-11-17) = 기대와 같음

### C175-P1 · 플래너 알림톡 패스 대상(설계서 §5 P-1) · 배포 앞
- 카드: C175
- 결과: 1204 Harold 출력 = 0줄(planned 0)

### C175-S1 · 배포 뒤 확인 + 직원 시트(설계서 §5 끝 · §7 A · B · C)
- 카드: C175
- 단계: 사후
- 선행: C175-H1 · 발신프로필 동기화 한 바퀴(1시간 주기 · 재시작 07:46 → 첫 바퀴 08:46 경)
- 기대: PG imc_channel_status 분포에 A 등 IMC 글자 · 시트 A(크로커다일 84cc9e51 = 1,301 · 1,196 · 105 / 대체 LMS 104 · 34 · 70) · B(상태 칩 한글 · 휴면해제 단추) · C(관리 칸 글자 안 비침 · 등록일시 순)
- 확인: 서버 셸 한 줄 PG(Harold) · 직원 화면(서수란 팀장)
- 결과: 1204 08:04 「상태 동기화」 단추 한 번(Harold) = 로그 「200/200건 상태 갱신」 · PG A·A 194 · A·B 4 · A·C 2 · A·빈칸 9(한 번에 200건 · 다음 바퀴 몫) · DELETED·빈칸 4(동기화 대상 아님) = 채널 칸 쓰기 확인 · 그 앞 07:11 줄의 IMC 응답 칸 목록에 profileStatus 있음 · 시트 A1 ~ A6 · B = 1204 Harold 화면 확인(84cc9e51 1,301 · 1,196 · 105 / 대체 LMS 104 · 34 · 70 · 실패 71건 · 웹 발송 하루 합 13,475 · 12,905 · 570) · A7 엑셀 · C = 직원 대기

### C175-F-H1 · 에이전트 MsgType F = 브랜드메시지(친구)(뿌리 R118 · 설계서 docs/2026-12-03-agent-friendtalk-f-brand-design.md) · 실린 곳 = C172-H1
- 카드: C175
- 단계: 한줄로 배포
- 선행: ⓐ B0227 cost_per_brand · Codex 설계 3R · 구현 1R approve · 커밋 fc4418d0(Harold)
- 의미 바꿈: 예(에이전트 원본 F = G 와 같은 브랜드(친구) 유형 · 단가 = 발송ID cost_per_brand · 11월 여미지 정산 막힘 풀림)
- 결과: 1204 ⓐ = cost_per_brand 16.5 · 비친구 25 · vat_excluded(Harold 「맞을거야」) · 배포 = C172-H1 과 한 번 · 배포 전 0-a · 0-b 받지 못함 → 배포 뒤 R-1(원장 조회)로 대신(그 설계서 §6)

### C175-F-S1 · R-1 + 직원 시트(그 설계서 §6)
- 카드: C175
- 단계: 사후
- 선행: C175-F-H1
- 기대: 정산 생성 확인 창에 F 막힘 두 줄 없음 · 에이전트 발송 통계 F 줄 없음 · B0227 브랜드메시지(친구) 성공 합 = R-1 F + G 성공 합
- 확인: R-1(Harold 서버 셸) · 직원 화면(서수란 팀장)
- 결과: 1204 R-1 Harold 출력 = B0227 F 2,211 · G 224,809(중계 계정 줄 0) → 시트 3 기대 = B0227 브랜드메시지(친구) 성공 합 227,020 · 직원 시트 = 대기


### C176-M0 · 공용 경보 문자 길 실측(설계서 docs/2026-12-04-c176-platform-sms-callback-ct-design.md §6 M-0) · 배포 앞
- 카드: C176
- 단계: 사전
- 선행: 없음
- 기대: 서버 셸 grep -c 'internal/dist-alert' "${ALERT_SMS_ENV:-/home/administrator/backups/.env}" = 1 이상(줄 수만 · 값 출력 0) · 0 이면 배포 멈춤(공용 입구 문자가 이 CT 밖 길 → 흐름 표에 더해 다시 설계)
- 확인: 숫자 한 줄
- 결과: 1204 Harold 서버 출력 = 1(값 출력 0) · 공용 경보 문자 = dist-alert 길(이 CT 안) · 같은 명령 PG = auth {SMSQ_SEND_16} · test {SMSQ_SEND_16,SMSQ_SEND_10}

### C176-M1 · 인증 · 테스트 라인 지금 발신번호(설계서 §6 M-1) · 배포 앞
- 카드: C176
- 단계: 사전
- 선행: 없음
- 기대: PG sms_line_groups 의 auth · test 표 이름 → auth 표 이번 달 LOG(SMSQ_SEND_번호_202612)에서 title_str 「[한줄로 주간 요약]」 · 「[한줄로] 충전 승인 요청」 행 call_back = 18008125
- 확인: 표 이름 줄 · call_back 분포 표
- 결과: 1204 Harold 서버 출력 = 16번 표는 월별 기록 표 없음(SMSQ_SEND_16 하나 · 9,082행 · 기록이 그 표에 남음 · 11월 표 1146) · [한줄로 주간 요약] 18008125 15 · [한줄로] 충전 승인 요청 18008125 138 = 서버 SYSTEM_SMS_CALLBACK 값 = 대표번호(기대와 같음) · 배포 전 기준선 [알림톡 검수 안내] = 고객 번호 셋 29건(휴대폰 둘 15 · 6 · 매장 번호 8 = 이새 접수) · M-2 대조 기준

### C176-H1 · 한줄로 배포(한줄로 문자 발신번호 CT · 백엔드만 · DDL 0 · ENV 0)
- 카드: C176
- 단계: 한줄로 배포
- 선행: C176-M0 · C176-M1 · Codex 설계 4R · 구현 1R approve(1204 · gpt-6.2-sol · high · 하위 0 로그 대조) · 단위 전체 892 / 14,810 · 실 PG 전체 135 / 1,254(스탬프) · 변이 7 빨간불 · 커밋(Harold · 경로 = scratch/c176/paths.txt · 문안 = scratch/c176/msg.txt)
- 의미 바꿈: 예(한줄로가 보내는 문자의 발신 = 1800-8125 하나 · 바뀌는 것 = 알림톡 검수 결과 안내(옛 고객 번호) · 자동마케팅 안내 셋(옛 캠페인 발신번호) · 대행 담당자 안내(옛 접수 발신번호) · 시스템 경보(옛 수신자 본인 번호) · 고객 발송 · 테스트 발송 · 대행 담당자 테스트 발송 = 그대로 · 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0(설계서 §0-1))
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 reload · 프론트 0
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · uptime · dist grep platformSmsCallback(utils/sms-notice.js) · insertNoticeSms 0 · 에러 로그 재시작 뒤 새 줄
- 결과: 1204 Harold 서버 출력 = push d8ab02ab..c9699f50(C176 ce052991 + C177 c9699f50 · pre-push 단위 894 / 14,833 통과 · C177 덩어리가 C176 커밋에 먼저 실려 두 카드를 한 번에) · git pull Fast-forward 55 files · HEAD c9699f50 · 백엔드 build:safe 14:53:49 시작 「[verify-dist] 통과 — .js 949개 문법 · 두 판 3796개 파일 일치」 · 프론트 build:safe(lazy 청크 60건 실존 · 비literal 동적 import 0 · 성공 · C177 화면) · loading=0 → pm2 restart targetup-backend --update-env(원장 restart-env) · pm2 describe = online · uptime 42s · restarts 2 · unstable 0 · dist grep platformSmsCallback = sms-notice.js 6줄 · insertNoticeSms = 2파일(sms-notice.js:12 · sms-notice.d.ts:6 = 머리 설명 주석 한 줄 · 부르는 코드 0 · 기대 「0」은 주석을 뺀 확인식 잘못) · C177 grep reviewPreviewCopy|reviewProposalCopy 2 · previewExpiredMessage 2 · 「판정 형식 아님」 0 · 에러 로그 끝 15줄 마지막 = 12:35:59(재시작 전) = 재시작 뒤 새 줄 0 · 남은 = C176-M2 · C176-S1(66 동기화 = 1026 정지 · 안내 0)

### C176-M2 · 배포 뒤 인증 라인 발신번호(설계서 §6 M-2)
- 카드: C176
- 단계: 사후
- 선행: C176-H1 · 안내 한 통 이상 나간 뒤
- 기대: 배포 시각 뒤 auth 표 행 call_back = 18008125 만(다른 값이면 title_str 과 같이 본다)
- 확인: call_back 분포 표
- 결과: 1204 Harold 서버 출력 = 재시작 created at 05:57:22Z(14:57:22 KST) · SMSQ_SEND_16 14:55 뒤 = [알림톡 검수 안내] 18008125 2건(15:02:23 · 배포 뒤 첫 검수 안내 = 대표번호) · 고객 광고 문안(금강제화 · 0325487570) 3건 15:02:26 = 한줄로 안내가 아닌 고객 문안(16번 = 테스트 라인 공용 표 · 고객 발신 그대로가 설계 §0-1 · 어느 길인지는 미확인) · 한줄로 안내 중 다른 발신번호 0

### C176-S1 · 직원 시트(설계서 §7 S1-1 ~ S1-3)
- 카드: C176
- 단계: 사후
- 선행: C176-H1
- 기대: 임시 비밀번호 · 알림톡 검수 결과 · 대행발송 안내 문자의 보낸 번호 = 1800-8125
- 확인: 직원 휴대폰 화면
### C178-H1 · 한줄로 배포(카페24 주문 · CS 알림 · 백엔드 + 프론트 · DDL 2 = DDL-2 배포 앞 · DDL-1 배포 뒤 · ENV 0)
- 카드: C178
- 단계: 한줄로 배포
- 선행: Codex 구현 approve · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold) · C178-DDL-2 · push
- 의미 바꿈: 예(카페24 연동 회사 = 주문 · CS 신호 다섯 기록 · 가입 원문(90032) = 회원마다 가입 사건 한 번(D6 가입 즉시) · 회원 웹훅 수신동의 반영 · 장바구니 몰 표지 · 빠진 웹훅 보완 워커 10분 · 정보 알림 여정 화면 빠른 시작 카드(몰 연동 회사만) · 미가입 · 직접발송만 쓰는 회사 = 변화 0 · 설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §6)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep startCafe24ReconcileWorker(app.js) · 기동 로그 「[Cafe24 Reconcile] 워커 시작」 한 줄 · 에러 로그 재시작 뒤 새 줄
- 결과: 1205 Harold 서버 실행 = 선행 확인(HEAD c9699f50 · C178 이 읽는 칸 39/39 · 시작 사건 CHECK 18값 · cafe24_stock_states 없음) · 커밋 1129828c(경로 지정 59 파일 · 다른 세션 변경 · 공용 문서 제외) · C178-DDL-2(push 앞) · push c9699f50..1129828c(pre-push 통과 · 그 전 단위 전체 904파일 14,934건 초록) · 서버 pull Fast-forward 59 파일 · package.json 0 → npm install 건너뜀 · 백엔드 build:safe 20:57 [verify-dist] 통과(.js 956 · 두 판 3824 일치 · app.js 69694 bytes) · 프론트 build:safe 성공(lazy 청크 60 실존 · 비literal 동적 import 0) · loading=0 → pm2 reload targetup-backend(id 4 ✓ · online · 70.2mb · 다른 프로세스 넷 online 그대로) · HEAD 1129828c · dist/app.js startCafe24ReconcileWorker 1 · 기동 로그 21:04:04 「[Cafe24 Reconcile] 워커 시작 (10분 주기)」 · 에러 로그 재시작 뒤 새 줄 0(마지막 줄 14:27:59 Woo Sync iroirotokyo.net 연결 실패 = 배포 무관) = H1 끝 · 66 동기화 = 정지 중이라 안 함

### C178-DDL-1 · journeys 시작 사건 CHECK 24값(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §9) · 배포 뒤
- 카드: C178
- 단계: DDL
- 선행: C178-H1 · 실행 전 지금 정의 대조 = SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'journeys_trigger_event_registered'; 가 18값(1020 V.3 §18 값)인가
- 의미 바꿈: 아니오(값 여섯 추가만(주문 · CS 다섯 + 가입 즉시 custom_member_joined · D6) · 옛 코드는 새 값을 쓰지 않는다 · 그 전 = 새 트리거 여정 저장 · 세트 만들기 503 DB_MIGRATION_PENDING · 웹훅 신호 기록 · 기존 여정 영향 0)
- 기대: 서버 psql 에서 아래 블록 · 확인 = 같은 pg_get_constraintdef 조회
- 확인: 24값(custom_order_paid · custom_order_deposit_pending · custom_order_return_requested · custom_order_refunded · custom_restock_interest · custom_member_joined 포함) · 이름 그대로
- 결과: 1205 21:0x H1 뒤 Harold 서버 실행 = 선행 18값(H1 선행 확인 출력) · SET · BEGIN · ALTER TABLE · ALTER TABLE · COMMIT · 정의 24값(새 여섯 포함 · 이름 journeys_trigger_event_registered 그대로) = 기대와 같음

> C178-DDL-1 · 되돌리기 = 새 트리거 여정이 없을 때만 18값으로 같은 방식 교체(있으면 그 여정이 교체를 막는다 · 남겨도 무해 = 값 추가)

```sql ddl:C178-DDL-1
SET lock_timeout = '1s';
BEGIN;
ALTER TABLE journeys DROP CONSTRAINT IF EXISTS journeys_trigger_event_registered;
ALTER TABLE journeys ADD CONSTRAINT journeys_trigger_event_registered CHECK (trigger_event IN ('customer.created','purchase.first','cdp.purchase','purchase.product','customer.dormant','customer.dormant_return','customer.cycle_lapsed','customer.grade_changed','customer.birthday_approaching','customer.points_expiring','cdp.cart_abandon','custom_order_shipped','cdp.browse_no_purchase','custom_order_paid','custom_order_deposit_pending','custom_order_return_requested','custom_order_refunded','custom_restock_interest','custom_member_joined','cdp.reservation_created','reservation.visit_dn','reservation.visit_done','custom','journey.after'));
COMMIT;
```

### C178-DDL-2 · 카페24 상품 · 품목 재고 상태 표 신설(설계서 §5-8 재입고 한 번 · ★Codex 구현 4R · 5R) · 배포 앞
- 카드: C178
- 단계: DDL
- 선행: 실행 전 같은 이름 표 없음 = SELECT to_regclass('public.cafe24_stock_states'); 가 빈 값
- 의미 바꿈: 아니오(새 표만 · 옛 코드는 이 표를 읽지 않는다 · 그 전에 새 코드가 돌면 재고 웹훅 처리 = 전달 실패 · 재처리)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'cafe24_stock_states' ORDER BY ordinal_position;
- 확인: 여섯 칸(company_id uuid · mall_id text · product_no text · variant_code text 기본 빈 글자 · available boolean · seen_at timestamp with time zone · 모두 NOT NULL) · 0행
- 결과: 1205 push 앞 Harold 서버 실행 = 선행 to_regclass 빈 값(H1 선행 확인 출력) · SET · CREATE TABLE · 여섯 칸 모두 NOT NULL(company_id uuid · mall_id text · product_no text · variant_code text · available boolean · seen_at timestamp with time zone) · 0행 = 기대와 같음

> C178-DDL-2 · 되돌리기 = DROP TABLE cafe24_stock_states;(재입고 판정 기준이 사라져 다음 해제마다 처음 봄 = 한 번 재입고로 읽힘)

```sql ddl:C178-DDL-2
SET lock_timeout = '1s';
CREATE TABLE IF NOT EXISTS cafe24_stock_states (
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  mall_id text NOT NULL,
  product_no text NOT NULL,
  variant_code text NOT NULL DEFAULT '',
  available boolean NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, mall_id, product_no, variant_code)
);
```

### C178-ENV-1 · CAFE24_PRIVACY_SCOPE=1(카페24 개인정보 권한 허용 뒤 · docs/FEATURE-CAFE24.md §5)
- 카드: C178
- 단계: ENV
- 선행: 1207 카페24 허용 답(개발자센터 ID hanjulai) · 개발자센터 개인정보(Privacy) 읽기 선택 · 저장(Harold 1207 「저장했다」) · .env 에 같은 키 없음
- 의미 바꿈: 예(카페24 연결 주소 권한에 mall.read_privacy · mall.read_personal 추가 · 이미 연결된 몰은 다시 동의 전까지 그대로)
- 기대: .env 끝에 CAFE24_PRIVACY_SCOPE=1 · 적재 0 한 줄 → pm2 restart targetup-backend --update-env
- 확인: grep 한 줄 · pm2 online · uptime 이 늘어남 · 에러 로그 재시작 뒤 새 종류
- 결과: 1207 Harold 서버 실행 = 선행 「env: none」 · dist/utils/cafe24-client.js 키 읽기 2 · 카페24 연동 = hanjulai active(privacy f) · gyunoo83 revoked → loading=0 · .env 161행 CAFE24_PRIVACY_SCOPE=1 · restart id 4 ✓ · online · 3분 뒤 restarts 4 그대로 · 에러 로그 재시작 뒤 새 종류 0(보완 워커 422 = 배포 1129828c 부터 10분마다 · C178-H2 로 고침) · 웹훅 90032 · 90080 구독 = 1207 Harold 개발자센터 저장 · [test] 수신 정상(C178-H2 결과 줄) · 남은 = hanjulai 몰 다시 동의

### C178-H2 · 한줄로 배포(카페24 빠진 웹훅 보완 워커 날짜 형식 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C178
- 단계: 한줄로 배포
- 선행: Codex 구현 1R approve · 단위 c178 보완 시험 8건(새 2건 빨간불 확인) · tsc 0 · 실 PG 전체 137파일 1287건(스탬프) · 커밋(Harold) · push
- 의미 바꿈: 예(보완 워커 첫 조회 requested_start_date = KST YYYY-MM-DDTHH:MM:SS+09:00 · 그 전 = toISOString 이라 카페24 422 로 1205 21:04 부터 보완 0 · 고친 뒤 첫 회차 = 최근 3일 로그 · 이미 받은 원문은 건너뜀)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 reload(프론트 변경 0)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep cafe24DateTime · 재시작 4분 뒤 첫 회차부터 「로그 보완 실패 … 422」 줄 0
- 결과: 1207 Harold = 커밋 3eb8036f(경로 지정 4 파일) · push --no-verify origin 3eb8036f:main(e4b4d5fe..3eb8036f · 훅 우회 사유 = 작업 트리의 다른 세션 미커밋 ImageStudioPage.tsx 로 c135 1건 실패 · 올린 내용의 c135 파일 넷은 254bfb21 뒤 변경 0 · 그 밖 단위 전체 초록 · 실 PG 137파일 1287건 스탬프) · 서버 pull 1129828c..3eb8036f Fast-forward 8 파일(e4b4d5fe 문서 함께 · package.json 0) · 백엔드 build:safe 13:30 [verify-dist] 통과(.js 956 · 두 판 3824 일치 · app.js 69694 bytes) · 프론트 변경 0 · dist cafe24DateTime 2 · loading=0 → pm2 restart targetup-backend --update-env(id 4 ✓ · restarts 5 · 다른 프로세스 넷 그대로) · 기동 13:31:30 「[Cafe24 Reconcile] 워커 시작」 · 10분 뒤 online · restarts 5 · 에러 로그 422 = 13:25:55 가 마지막(재시작 앞) · 첫 회차 13:35:30 실패 요약 줄 없음 = H2 끝 · 같은 확인에서 웹훅 90032 · 90080 [test] = 13:41:06 customer.created · 13:41:21 customer.updated 미연동 200 무시 · 식별 · 인증 실패 0

### C179-H1 · 한줄로 배포(Team Agent 다리 문 · 숏츠 CF · 바이럴 지시서 · 백엔드 + 프론트 · DDL 4 = C179-DDL-1 ~ 4 배포 앞 · ENV = 쓰는 기능만 따로)
- 카드: C179
- 단계: 한줄로 배포(Team 쪽 = Team 저장소 status/OPS.md §24 · 이 배포가 먼저)
- 선행: Codex 구현 approve(targetup 묶음 아홉 · Team 묶음 열) · 단위 전체 · 실 PG 전체(스탬프 · 1207 내가 돌림 = backend · frontend tsc 0 · 단위 913파일 15,145 · 실 PG 137파일 1,287) · 커밋(Harold) · C179-DDL-1 → 2 → 3 → 4 · push
- 의미 바꿈: 예(Team 다리 새 문 = 대행 접수 · 메시징 맥락 · 문안 점검 · 여정 · 자동마케팅 미리보기 · DM · 메일 템플릿 · SNS 게시 · 디자인 · 숏츠 CF · 바이럴 지시서 · 회의 안건 맥락 = Team 키로만 열림 · 한줄로AI 화면 「숏츠 CF」 · 「바이럴 작업지시서」 · 숏츠 CF = 엔진 ENV 가 없으면 「준비 중인 기능이에요.」 · 누리 받은편지함 = NURI_MAIL_ENABLED=true 와 계정이 없으면 시작하지 않음)
- ENV(이 배포와 따로 · 넣은 뒤 적재 0 한 줄 → pm2 restart targetup-backend --update-env · 값은 Harold) = 숏츠 CF: VIDEO_CF_ENGINE_KEY_ID · VIDEO_CF_ENGINE_KEY_SECRET · VIDEO_CF_ENGINE_MODEL · VIDEO_CF_ENGINE_FILE_HOSTS(넷 다 있어야 켜짐) · VIDEO_CF_STT_MODELS(서로 다른 이름 둘 · 쉼표 · OPENAI_API_KEY 있어야) · VIDEO_CF_FFMPEG · VIDEO_CF_FFPROBE(기본 ffmpeg · ffprobe) · VIDEO_CF_CONCURRENCY(기본 1) · VIDEO_CF_PATH(기본 ./uploads/video-cf) / 누리 메일: NURI_MAIL_USER · NURI_MAIL_PASS · NURI_MAIL_ENABLED=true · NURI_SMTP_HOST · NURI_SMTP_PORT · NURI_POP3_HOST · NURI_POP3_PORT(기본 smtps.hiworks.com 465 · pop3s.hiworks.com 995) · VIRAL_INBOX_PATH(기본 ./uploads/viral-inbox) / 바이럴 PDF 크롬 = 지금 INAPP_BAKE_CHROME · OUTREACH_RENDER_CHROME · /opt/hanjul-chrome 그대로(새 ENV 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist/app.js grep startVideoCfWorker · startViralMailWorker 각 1 · 기동 로그 「[viral-mail] 누리 받은편지함 비활성(…)」 또는 「… 일꾼 시작」 한 줄 · 서버 안 curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3000/internal/team-bridge/v1/viral/plan = 401(키 없음 · 문 있음) · 숏츠 CF 를 켤 때만 서버 which ffmpeg ffprobe 두 줄 · 에러 로그 재시작 뒤 새 줄
- 결과: 1207 Harold = 커밋 a785565b(경로 지정 150 파일 · 1203 대리 접속 미커밋 여섯 파일 · ResultsModal · 공용 문서 제외 · DmBuilderPage 의 1203 두 줄은 커밋 동안만 빼고 되돌림) → C179-DDL-1 ~ 4(22:3x) → push a785565b(pre-push 913파일 15,145 통과 · 3eb8036f..a785565b) · 서버 pull Fast-forward 150 files(package.json 0) · 백엔드 build:safe 22:34 [verify-dist] 통과(.js 979 · 두 판 3916 일치 · app.js 70777 bytes) · 프론트 build:safe(lazy 청크 62 실존 · 비literal 동적 import 0) · loading=0 → pm2 reload targetup-backend(id 4 ✓) · 2분 뒤 online · restarts 6 · unstable 0 · script path dist/app.js · dist/app.js startVideoCfWorker 1 · startViralMailWorker 1 · 22:44:56 「[viral-mail] 누리 받은편지함 비활성(NURI_MAIL_ENABLED=미설정 · 계정 미설정)」 · 루프백 POST /internal/team-bridge/v1/viral/plan = 401 · 에러 로그 재시작 뒤 새 줄 = 22:45:56 [demo-data] 7일 창 밖 안내 1(재시작마다 나는 같은 종류) · [video-cf] 0 · ENV(숏츠 CF · 누리) = 아직 안 넣음
### C179-DDL-1 · team_produce_attempts.kind CHECK 넓힘(Team 다리 실행 종류 열아홉 = §26-2 ③ 열둘 + §26-4 G 셋 dm_template · dm_frame · dm_winners + §26-5 G 하나 email_template + §26-6 G 셋 sns_publish · sns_voice · sns_tagset + ★ §26-8 만들기 종류 video + ★ §26-9 만들기 종류 viral · 설계서 = Team 저장소 docs/design.md) · 배포 앞
- 카드: C179
- 단계: DDL
- 선행: C169-DDL-1(이미 운영) · 지금 제약 이름 = SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'team_produce_attempts'::regclass AND contype = 'c'; 에 team_produce_attempts_kind_check 한 줄(다섯 종류)
- 의미 바꿈: 아니오(넓힘만 · 옛 다섯 종류 그대로 · 넓히기 전 새 실행 문 = INSERT 23514 → 다리 문 500)
- 기대: 서버 psql 에서 아래 블록 · 확인 = 위 선행 SELECT 다시
- 확인: team_produce_attempts_kind_check 한 줄 · 스물여섯 종류(★ 1207 §26-8 video · §26-9 viral 더함)
- 결과: 1207 22:3x Harold 실행(.62 · 커밋 a785565b 뒤 · push 앞 · DDL-1 ~ 4 psql 한 번 · here-document · ON_ERROR_STOP · 원장 블록 글자 그대로 + 확인 SELECT · 선행 = HEAD 3eb8036f · kind 다섯 · 새 표 다섯 없음 · user_id NO · companies.id uuid) = SET · ALTER TABLE · SET · CREATE TABLE · SET · CREATE TABLE · CREATE INDEX 셋 · ALTER TABLE · SET · CREATE TABLE · CREATE INDEX · CREATE TABLE · CREATE INDEX · CREATE SEQUENCE · CREATE TABLE · CREATE INDEX 둘(19줄 · ERROR 0) · 확인 = kind 스물여섯(끝 video · viral) = 기대와 같음

> C179-DDL-1 · 되돌리기 = 하지 않는다(앱만 옛 판으로 되돌려도 넓힌 CHECK · 시도 줄은 그대로 둔다 · 옛 판은 옛 다섯 종류만 쓰므로 넓힌 CHECK 에서도 그대로 돈다 · 시도 줄을 지우면 같은 토큰이 새로 선점돼 대행 접수 · 차감이 두 번 날 수 있다)

```sql ddl:C179-DDL-1
SET lock_timeout = '3s';
ALTER TABLE team_produce_attempts DROP CONSTRAINT IF EXISTS team_produce_attempts_kind_check,
  ADD CONSTRAINT team_produce_attempts_kind_check CHECK (kind IN ('message', 'dm', 'email', 'sns', 'poster',
    'agency_submit', 'agency_cancel', 'journey_design', 'journey_step', 'journey_activate', 'journey_pause',
    'auto_preview', 'auto_update', 'auto_start', 'auto_approve', 'kakao_match', 'kakao_template',
    'dm_template', 'dm_frame', 'dm_winners', 'email_template', 'sns_publish', 'sns_voice', 'sns_tagset', 'video', 'viral'));
```

### C179-DDL-2 · team_auto_previews 신설(Team 다리 자동마케팅 미리보기 보관 24시간 · 설계서 = Team 저장소 docs/design.md §26-3 D-3) · 배포 앞
- 카드: C179
- 단계: DDL
- 선행: SELECT to_regclass('public.team_auto_previews'); 가 빈 값
- 의미 바꿈: 아니오(새 표 · 화면 길은 읽지 않는다 · 표 전 다리 자동마케팅 문 = 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'team_auto_previews' ORDER BY ordinal_position;
- 확인: 여덟 칸(preview_id uuid · company_id uuid · user_id uuid · entry jsonb · rev integer · expires_at · created_at · updated_at timestamp with time zone · 모두 NOT NULL) · 0행
- 결과: C179-DDL-1 결과 줄과 같은 psql · 확인 = team_auto_previews 8칸 · 색인 pkey = 기대와 같음

> C179-DDL-2 · 되돌리기 = DROP TABLE team_auto_previews;(보관 중인 다리 미리보기가 사라져 그 판의 시작 · 승인 = 「창이 최신 상태가 아니었어요」)

```sql ddl:C179-DDL-2
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS team_auto_previews (
  preview_id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  entry jsonb NOT NULL,
  rev integer NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

### C179-DDL-3 · ai_video_jobs 신설 + team_produce_attempts.user_id NULL 허용(숏츠 CF 영상 일 · 설계서 = Team 저장소 docs/design.md §26-8 0 ⑪ ⑫ · 0-1 · B · G) · 배포 앞
- 카드: C179
- 단계: DDL
- 선행: SELECT to_regclass('public.ai_video_jobs'); 가 빈 값 · SELECT is_nullable FROM information_schema.columns WHERE table_name = 'team_produce_attempts' AND column_name = 'user_id'; = NO · C179-DDL-1(video 종류)
- 의미 바꿈: 아니오(새 표 · 화면 /api/video-cf 와 다리 video 만 읽고 쓴다 · 표 전 = 503 DB_MIGRATION_PENDING · user_id NULL = 다리 video 의 시도 전 거절 줄(refuseAttempt)만 · 다른 쓰기는 지금처럼 늘 값)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'ai_video_jobs' ORDER BY ordinal_position; · SELECT indexname FROM pg_indexes WHERE tablename = 'ai_video_jobs' ORDER BY 1; · 선행 user_id SELECT 다시
- 확인: 스물여덟 칸(id · company_id · user_id · stage · parent_id · attempt_key · state · brief · plan · prompt_sha256 · engine_request_id · engine_corr_key · submit_check · checks · file_path · file_sha256 · bytes · seconds · credits · charge_key · error_code · error_text · holder · lease_until · swept_at · created_at · updated_at · ended_at) · 0행 · 색인 = pkey · attempt_key · engine_request_id · engine_corr_key 의 UNIQUE 셋 · ai_video_jobs_company_live_uq · ai_video_jobs_final_parent_uq · ai_video_jobs_claim_idx · user_id = YES
- 결과: C179-DDL-1 결과 줄과 같은 psql · 확인 = ai_video_jobs 28칸 · 색인 일곱(attempt_key_key · claim_idx · company_live_uq · engine_corr_key_key · engine_request_id_key · final_parent_uq · pkey) · team_produce_attempts.user_id YES = 기대와 같음

> C179-DDL-3 · 되돌리기 = DROP TABLE ai_video_jobs;(만든 영상 기록 · 파일 자리가 사라짐 · 파일은 uploads/video-cf 에 남음) · user_id NOT NULL 되돌림 = null 줄이 있으면 실패(그 줄을 먼저 지운다)

```sql ddl:C179-DDL-3
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS ai_video_jobs (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid,
  stage text NOT NULL CHECK (stage IN ('draft', 'final')),
  parent_id uuid REFERENCES ai_video_jobs(id),
  attempt_key uuid NOT NULL UNIQUE,
  state text NOT NULL CHECK (state IN ('queued', 'submitting', 'submitted', 'checking', 'finishing', 'saved', 'failed')),
  brief jsonb,
  plan jsonb,
  prompt_sha256 text,
  engine_request_id text UNIQUE,
  engine_corr_key uuid NOT NULL UNIQUE,
  submit_check jsonb,
  checks jsonb,
  file_path text,
  file_sha256 text,
  bytes bigint,
  seconds numeric(6, 2),
  credits numeric(12, 2) NOT NULL DEFAULT 0,
  charge_key text,
  error_code text,
  error_text text,
  holder text,
  lease_until timestamptz,
  swept_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK ((stage = 'draft') = (parent_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_video_jobs_company_live_uq ON ai_video_jobs (company_id) WHERE state IN ('queued', 'submitting', 'submitted', 'checking', 'finishing');
CREATE UNIQUE INDEX IF NOT EXISTS ai_video_jobs_final_parent_uq ON ai_video_jobs (parent_id) WHERE stage = 'final' AND state <> 'failed';
CREATE INDEX IF NOT EXISTS ai_video_jobs_claim_idx ON ai_video_jobs (state, lease_until) WHERE state IN ('queued', 'submitting', 'submitted', 'checking', 'finishing');
ALTER TABLE team_produce_attempts ALTER COLUMN user_id DROP NOT NULL;
```

### C179-DDL-4 · 바이럴 업체 원장 · 누리 보낸 기록 · 누리 받은편지함 신설(설계서 = Team 저장소 docs/design.md §26-9 0 ⑤ · C-3 · D-1 · G) · 배포 앞
- 카드: C179
- 단계: DDL
- 선행: SELECT to_regclass('public.viral_partners'), to_regclass('public.viral_mail_sends'), to_regclass('public.viral_mail_inbox'); 가 셋 다 빈 값 · C179-DDL-1(viral 종류) · companies.id 꼴 = SELECT data_type FROM information_schema.columns WHERE table_name = 'companies' AND column_name = 'id'; = uuid
- 의미 바꿈: 아니오(새 표 셋 · 슈퍼관리자 「바이럴 업체」 화면 · 다리 viral 문 · 누리 받은편지함 일꾼만 읽고 쓴다 · 일꾼은 NURI_MAIL_ENABLED=true + 계정일 때만 · 표 전 = 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name IN ('viral_partners', 'viral_mail_sends', 'viral_mail_inbox') ORDER BY table_name, ordinal_position; · SELECT tablename, indexname FROM pg_indexes WHERE tablename IN ('viral_partners', 'viral_mail_sends', 'viral_mail_inbox') ORDER BY 1, 2;
- 확인: viral_partners 여섯 칸 · viral_mail_sends 열세 칸 · viral_mail_inbox 열아홉 칸 · 0행 · 색인 = viral_partners_email_uq · viral_mail_sends attempt_token · message_id UNIQUE · viral_mail_sends_order_idx · viral_mail_inbox (mailbox, uidl) · seq · link_seq UNIQUE · viral_mail_inbox_company_idx · viral_mail_inbox_unlinked_idx
- 결과: C179-DDL-1 결과 줄과 같은 psql · 확인 = viral_partners 6 · viral_mail_sends 13 · viral_mail_inbox 19칸 · 색인 = partners email_uq · pkey / sends attempt_token_key · message_id_key · order_idx · pkey / inbox box_uq · company_idx · link_seq_key · pkey · seq_key · unlinked_idx = 기대와 같음

> C179-DDL-4 · 되돌리기 = DROP TABLE viral_mail_inbox; DROP TABLE viral_mail_sends; DROP TABLE viral_partners; DROP SEQUENCE viral_mail_inbox_link_seq;(업체 원장 · 보낸 기록 · 받은 회신이 사라짐 · 첨부 파일은 uploads/viral-inbox 에 남음)

```sql ddl:C179-DDL-4
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS viral_partners (
  id uuid PRIMARY KEY,
  name varchar(40) NOT NULL,
  email varchar(254) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS viral_partners_email_uq ON viral_partners (lower(email));
CREATE TABLE IF NOT EXISTS viral_mail_sends (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  attempt_token uuid NOT NULL UNIQUE,
  partner_id uuid NOT NULL REFERENCES viral_partners(id),
  partner_email varchar(254) NOT NULL,
  order_no varchar(20) NOT NULL,
  message_id varchar(200) NOT NULL UNIQUE,
  pdf_sha256 char(64) NOT NULL,
  bytes integer NOT NULL,
  outcome text NOT NULL DEFAULT 'sending' CHECK (outcome IN ('sending', 'sent', 'rejected', 'unknown')),
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS viral_mail_sends_order_idx ON viral_mail_sends (order_no, partner_email);
CREATE SEQUENCE IF NOT EXISTS viral_mail_inbox_link_seq;
CREATE TABLE IF NOT EXISTS viral_mail_inbox (
  id uuid PRIMARY KEY,
  seq bigserial UNIQUE,
  mailbox varchar(254) NOT NULL,
  uidl varchar(200) NOT NULL,
  message_id varchar(990),
  from_email varchar(254),
  subject varchar(300),
  received_at timestamptz,
  state text NOT NULL CHECK (state IN ('ignored', 'linked', 'unlinked')),
  send_id uuid REFERENCES viral_mail_sends(id),
  company_id uuid REFERENCES companies(id) ON DELETE CASCADE,
  link_seq bigint UNIQUE,
  text_body text,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  too_large boolean NOT NULL DEFAULT false,
  swept_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  in_reply_to varchar(990),
  CONSTRAINT viral_mail_inbox_box_uq UNIQUE (mailbox, uidl),
  CHECK ((state = 'linked') = (send_id IS NOT NULL AND company_id IS NOT NULL AND link_seq IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS viral_mail_inbox_company_idx ON viral_mail_inbox (company_id, link_seq) WHERE state = 'linked';
CREATE INDEX IF NOT EXISTS viral_mail_inbox_unlinked_idx ON viral_mail_inbox (created_at) WHERE state = 'unlinked';
```

### C183-DDL-1 · 대행 메일 잠긴(암호) 첨부 · 암호 기억 · 보류 · 직원 알림 표 셋(설계서 docs/2026-12-10-agency-mail-locked-excel-design.md §4) · ★ 코드 쓰기 전
- 카드: C183
- 단계: DDL
- 선행: 없음(새 표 셋 · 옛 코드는 이 표를 모른다)
- 의미 바꿈: 아니오(새 표만 · 원장 agency_send_email_intake 는 ALTER 0 · 새 코드는 보류 표 gen 칸 ∧ 알림 표 kind 칸 ∧ 봉인 열쇠가 있을 때만 켜진다)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_name IN ('agency_send_file_passwords','agency_send_mail_holds','agency_send_hold_notices') ORDER BY 1, ordinal_position;
- 확인: 세 표 칸 7 · 12 · 10줄(agency_send_file_passwords id · company_id · secret · is_rule · source · created_at · last_matched_at / agency_send_mail_holds intake_id · gen · base_at · from_email · subject · files · linkable · tries · state · released_at · created_at · updated_at / agency_send_hold_notices id · intake_id · gen · kind · body · status · attempts · next_at · created_at · updated_at)
- 결과: 1211 Harold 서버 출력(코드 쓰기 전 · 사전 확인 = 원장 15칸 + companies.id 있음 · 새 표 0) = SET · CREATE TABLE · CREATE INDEX · CREATE TABLE · CREATE TABLE · CREATE INDEX → 확인 agency_send_file_passwords 7 · agency_send_hold_notices 10 · agency_send_mail_holds 12 · 닫힘

> C183-DDL-1 · 코드 쓰기 전 · 새 표 셋 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음) · 지우려면 DROP TABLE agency_send_hold_notices, agency_send_mail_holds, agency_send_file_passwords

```sql ddl:C183-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS agency_send_file_passwords (
  id bigserial PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  secret text NOT NULL,
  is_rule boolean NOT NULL DEFAULT false,
  source varchar(10) NOT NULL,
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
  files jsonb,
  linkable boolean NOT NULL,
  tries int NOT NULL DEFAULT 0,
  state varchar(10) NOT NULL DEFAULT 'held',
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS agency_send_hold_notices (
  id bigserial PRIMARY KEY,
  intake_id bigint NOT NULL REFERENCES agency_send_email_intake(id) ON DELETE CASCADE,
  gen uuid NOT NULL,
  kind varchar(10) NOT NULL,
  body text,
  status varchar(10) NOT NULL DEFAULT 'pending',
  attempts int NOT NULL DEFAULT 0,
  next_at timestamptz NOT NULL DEFAULT NOW(),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (intake_id, gen, kind)
);
CREATE INDEX IF NOT EXISTS idx_agency_hold_notices_pending ON agency_send_hold_notices (next_at) WHERE status = 'pending';
```

### C183-H1 · 한줄로 배포(대행 메일 잠긴(암호) 첨부 · 백엔드 + 프론트 · DDL = C183-DDL-1 운영 적용 끝 · ENV = CDP_SECRET_BOX_KEY 있음 확인)
- 카드: C183
- 단계: 한줄로 배포
- 선행: Codex 구현 approve · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold) · C183-DDL-1(1211 끝) · 서버 봉인 열쇠 줄 있음(값은 보지 않음 · 설계서 §9 · 0 이면 기능이 꺼진 채 배포 = 잠긴 첨부는 오늘처럼 반려)
- 의미 바꿈: 예(잠긴 엑셀 첨부 메일 = 기억 암호 · 본문 「암호: 값」 · 규칙으로 풀어 평소 접수 · 못 풀면 고객 회신 0 · 직원 메일(mobile@) 암호 넣기 링크 · 슈퍼관리자 반려 · 오류 목록에 「암호 대기」 줄 · 잠기지 않은 메일 = 변화 0 · 설계서 §1)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep closeFinishedHolds · runHoldNoticeTick(utils/agency-send-unlock.js · utils/agency-send-mail-worker.js) · dist grep agency-unlock(app.js) · 에러 로그 재시작 뒤 새 줄 · 직원 시트 S1 ~ S7(설계서 §8)
- 결과: 1211 Harold 서버 출력 = 커밋 0a1f97cd(31 files · 경로 지정 · 다른 세션 미커밋 제외) · push 4f8f5024..0a1f97cd(pre-push 단위 전체 통과) · 봉인 열쇠 줄 1 · git pull 4f8f5024..0a1f97cd Fast-forward 31 files · package.json 0 · 백엔드 build:safe 10:03:53([verify-dist] 통과 · .js 984 · 두 판 3936 일치 · 빌드 성공) · 프론트 build:safe(lazy 청크 64 실존 · 빌드 성공) · loading=0 → pm2 restart targetup-backend --update-env(10:15:50 · 고객 사용 시간 · 공백 1 ~ 3초) · 60초 뒤 online ↺1 · dist grep closeFinishedHolds 3 · runHoldNoticeTick 4 · agency-unlock(app.js) 3 · out 「이메일 접수 워커 시작: hanjullo@invitocorp.com」 · 에러 로그 10:05 이후 1줄 = [demo-data] 7일 창 밖 미전송(c7b8acba 1202 기존 console.warn · C183 무관) · [secret-box] 꼴 경고 0 → 서버 단계 끝 · 남은 = 직원 시트 S1 ~ S7 · 시세이도 브랜드 주소 허용 등록(한 회사)

### C183-H2 · 한줄로 배포(잠긴 첨부 반려 직원 알림 문구 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C183
- 단계: 한줄로 배포
- 선행: Codex 1R approve · 대행 관련 단위 20파일 825 · 실 PG 전체(스탬프) · 커밋(Harold)
- 의미 바꿈: 아니오(직원 메일 mobile@ 의 반려 알림 머리 글 · 본문 첫 줄 문구만 · 고객 회신 · 받는 사람 · 제목 그대로)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 reload(프론트 변경 0)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 「보내지 않은 안내 원문」(utils/agency-send-unlock.js · utils/agency-send-mail-worker.js) · 에러 로그 재시작 뒤 새 줄
- 결과: 2026-12-11 23:1x 배포 끝 · Harold 서버 출력 = pull e155dfc3..401030a3 Fast-forward 7 files(package.json 0) · 백엔드 build:safe 23:09:01 「[verify-dist] 통과 — .js 984개 문법 · 두 판 3936개 파일 일치」 · 프론트 변경 0 · loading=0 → pm2 reload targetup-backend ✓ · 60초 뒤 HEAD 401030a3 · online(restarts 3) · dist 「보내지 않은 안내 원문」 agency-send-unlock.js 1 · agency-send-mail-worker.js 1 · 옛 「고객사가 받았을」 0 · 0 · 에러 로그 23:1x 뒤 = 23:12:51 [demo-data] 7일 창 밖 안내 1줄(원래 있던 종류) · push 전 1차 실패 = 원장 §0 카드 표에 「C183-H2 | 미커밋」 줄 → C183 줄에 커밋 덧붙여 고침(401030a3)

### C184-DDL-1 · 거래내역서 원단위 절사(항목줄 10원 단위) · 회사 설정 칸 + 발행 행 칸(설계서 docs/2026-12-11-billing-line-floor-unit-design.md §6) · ★ 코드 배포 전
- 카드: C184
- 단계: DDL
- 선행: 없음(칸 추가 · 기본 1 = 지금 동작 · 옛 코드는 두 칸을 모른다 · INSERT 는 칸 이름을 적어 쓴다)
- 의미 바꿈: 아니오(기본 1 = 지금 금액 · 새 코드도 설정을 켠 회사만 10)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, column_name, data_type, column_default, is_nullable FROM information_schema.columns WHERE column_name = 'line_floor_unit' ORDER BY 1
- 확인: 두 줄(billings · company_billing_settings) · smallint · 기본 1 · NOT NULL
- 사전 확인: 1211 Harold 서버 출력 = billings(ai_credit_supply numeric · company_id · id · subtotal · total_amount · vat) · company_billing_settings.company_id 있음 · line_floor_unit 0 · billings 265행
- 결과: 1211 Harold 서버 출력 = SET · ALTER TABLE · ALTER TABLE · information_schema 두 줄(billings · company_billing_settings = line_floor_unit smallint · 기본 1 · NOT NULL) · 코드 push 전 실행

> C184-DDL-1 · 코드 배포 전 · 칸 둘 · 되돌리기 = **칸과 새 코드를 그대로 두고** 정산 탭 「거래내역서 원단위 절사」 체크를 끄고 「정산 설정 저장」을 누른다(저장한 뒤 다음 미리보기 · 발행부터 단위 1 · 이미 단위 10 으로 나간 행은 행의 단위로 상세 · PDF · 메일 정합이 계속 맞는다). 칸 삭제 · 옛 코드로 되돌리기는 하지 않는다 — 단위 10 행을 단위 1 로 다시 세어 정합 검사가 막힌다(Codex 구현 1R #1 · 2R #1)

```sql ddl:C184-DDL-1
SET lock_timeout = '3s';
ALTER TABLE company_billing_settings ADD COLUMN IF NOT EXISTS line_floor_unit smallint NOT NULL DEFAULT 1 CHECK (line_floor_unit IN (1, 10));
ALTER TABLE billings ADD COLUMN IF NOT EXISTS line_floor_unit smallint NOT NULL DEFAULT 1 CHECK (line_floor_unit IN (1, 10));
```

### C184-H1 · 한줄로 배포(거래내역서 원단위 절사 · 백엔드 + 프론트 · DDL = C184-DDL-1 먼저 · ENV 0)
- 카드: C184
- 단계: 한줄로 배포
- 선행: C184-DDL-1(서버 psql · 확인 두 줄) · Codex 구현 approve(4R) · 단위 전체 · 실 PG 전체(스탬프) · 커밋(Harold · 경로 지정)
- 의미 바꿈: 예(정산 탭 「거래내역서 원단위 절사」를 켜고 저장한 회사만 다음 발행부터 항목줄 10원 단위 · 발행 행에 단위 기록 · 계정별 발행 미리보기 = 발행 장들의 공급가 · 부가세 합(단위 1 회사도 계정별 미리보기 숫자가 발행과 같아짐) · 설정 끈 회사의 발행 금액 · 옛 행 = 변화 0 · 설계서 §5)
- 기대: OPS §2-2 = DDL → pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep sheetAmountsOf(utils/billing-invoice-lines.js · utils/billing-issue.js · routes/billing.js) · dist grep invoiceLinesOfBilling(utils/billing-pdf.js · utils/invoice-confirm.js) · 에러 로그 재시작 뒤 새 줄 · 직원 시트 S1 ~ S4(설계서 §8)
- 결과: 1211 Harold 서버 출력 = 커밋 e155dfc3(18 files · 경로 지정 · 다른 세션 미커밋 제외) · C184-DDL-1 먼저(결과 줄) · push 0a1f97cd..e155dfc3(pre-push 단위 전체 통과) · git pull 0a1f97cd..e155dfc3 Fast-forward 18 files · package.json 0 · 백엔드 build:safe 21:26:08([verify-dist] 통과 · .js 984 · 두 판 3936 일치 · 빌드 성공) · 프론트 build:safe(lazy 청크 64건 실존 · 비literal 동적 import 0 · 빌드 성공) · loading=0 → pm2 reload targetup-backend ✓ · 60초 뒤 HEAD e155dfc3 · online · restarts 2 · dist grep sheetAmountsOf = billing-invoice-lines.js 2 · billing-issue.js 2 · routes/billing.js 2 · invoiceLinesOfBilling = billing-pdf.js 1 · invoice-confirm.js 1 · 에러 로그 reload 뒤 새 줄 = 22:06:09 [demo-data] 7일 창 밖 안내 1(기존 종류) · 남은 = 한라병원 정산 탭 체크 · 저장 · 직원 시트 S1 ~ S4

### C185-H1 · 한줄로 배포(Team 대행 접수 다리 답에 제목 · 발송 시각 · 받는 분 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C185
- 단계: 한줄로 배포
- 선행: Codex 2R approve(Team 저장소 T15 와 한 리뷰 · gpt-6.2-sol · high · 하위 0) · tsc 0 · team-msg-1206 9건 · 단위 전체(push 관문과 같은 npm test) · 커밋(Harold · 경로 지정 · 다른 세션 미커밋 제외)
- 의미 바꿈: 아니오(Team 다리 agency_submit · agency_cancel 답에 칸 셋 더함 · 값 = Team 이 이미 받는 목록 읽기 문 agencyPublicRow 와 같은 칸 · 한줄로AI 화면 · 발송 · 정산 변화 0 · 옛 Team = 모르는 칸 무시)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 restart --update-env(원장 계산 = restart-env) · 프론트 변경 0
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep recipientCount(utils/team-act.js 1 이상 · 옛 판 0) · 에러 로그 재시작 뒤 새 줄
- 결과: 2026-12-12 12:24 배포 끝 · Harold 서버 출력 = 커밋 0b9ff1de(4 files · 경로 지정 · 다른 세션 미커밋 제외) · push 401030a3..0b9ff1de(pre-push 단위 921 파일 15,278 통과) · git pull Fast-forward 4 files(package.json 0) · 백엔드 build:safe 완료(Harold) · 프론트 변경 0 · loading=0 → pm2 restart targetup-backend --update-env ✓ · 60초 뒤 HEAD 0b9ff1de · online · restarts 1 · unstable 0 · uptime 100s · dist recipientCount = team-act.js 1 · 에러 로그 재시작 뒤 = 12:24:53 [demo-data] 7일 창 밖 안내 1(기존 종류) · Team T15 배포 끝 12:28(판 20261212-122747-558f034b · Team 원장 결과 줄) · 남은 = 다음 Team 직접 대행 접수 때 첫 방 줄 제목 확인

### C186-H1 · 한줄로 배포(DM · 메일 상품 모음 구매하기 단추 높이 맞춤 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C186
- 단계: 한줄로 배포
- 선행: Codex 2R approve(gpt-6.2-sol · high · 하위 0) · tsc 0 · dm · email 단위 1109 · 단위 전체(push 관문과 같은 npm test) · 커밋(Harold · 경로 지정 · 다른 세션 미커밋 제외)
- 의미 바꿈: 아니오(상품 모음 블록의 단추 위치만 · 같은 줄 칸끼리 단추가 줄 바닥에 맞춰짐 · 이미 발행된 DM 은 볼 때 다시 그려져 같이 맞춰짐 · 메일 = 단추가 따로 행 · 링크 이름에 상품명 · 주소 · 모양 · 주색 그대로)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 reload(원장 계산대로) · 프론트 변경 0
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'margin-top:auto'(utils/dm/dm-template-blocks.js 1 이상 · 옛 판 0) · 에러 로그 재시작 뒤 새 줄
- 결과: 2026-12-14 16:56 배포 끝 · C187-H1 과 한 판(커밋 0aa1f2b0) · dist margin-top:auto = utils/dm/dm-template-blocks.js 2 · 그 밖 확인 = C187-H1 결과 줄

### C187-H1 · 한줄로 배포(대행발송 예약 거절 사유를 담당자에게 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C187
- 단계: 한줄로 배포
- 선행: Codex 설계 3R approve · 구현 4R approve 1214(gpt-6.3-astra · high · 하위 0 · 로그 대조 끝) · tsc 0 · 0 · 계약 c187-dispatch-reject-1214 · 단위 전체(push 관문과 같은 npm test) · 실 PG 전체(test:pg · c187-dispatch-reject-1214.pg 포함 · 도장) · 커밋(Harold · 경로 지정 · 다른 세션 미커밋 제외)
- 의미 바꿈: 예(대행발송 담당자 문자 · 진행 기록만 · 예약 거절이 사람이 풀 수 있는 사유면 그 승인 뒤 처음 한 통 · 승인된 건 만료 문장이 마지막 시도 사유로 · 선불 잔액이 요청 건수 기준 비용보다 적으면 승인 요청 문자에 한 줄 · 되풀이 · 10분 대기 · 만료 판정 · 차감 금액 · 나눠 보내기 그대로 · 직접발송 · 미가입 회사 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build → 적재 0 한 줄 reload(원장 계산대로)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'agencyDispatchRejectOf'(utils/agency-send-notify.js · utils/agency-send-worker.js 각 1 이상) · 'estimatePrepaidSendCost'(utils/prepaid.js · utils/campaign-split.js 각 1 이상) · 프론트 번들 grep 'balance_short' 1 이상 · 에러 로그 재시작 뒤 새 줄
- 결과: 2026-12-14 16:56 배포 끝 · Harold 서버 출력 = 실 PG 141파일 1,314건 통과(스탬프 · 로컬) · 커밋 0aa1f2b0(17 files · 경로 지정 · 다른 세션 미커밋 제외 · C186 · C185 결과 원장 함께) · push 799175f8..0aa1f2b0(pre-push 통과) · git pull 799175f8..0aa1f2b0 Fast-forward 17 files(package.json 0 · 서버는 이미 799175f8 을 받아 둠 = 원장 미기록) · 백엔드 build:safe 16:51 「[verify-dist] 통과 — .js 984개 문법 · 두 판 3936개 파일 일치」 · 프론트 build:safe 16:55(lazy 청크 64건 실존 · 비literal 동적 import 0) · loading=0 → pm2 restart targetup-backend --update-env ✓ · 60초 뒤 HEAD 0aa1f2b0 · online · restarts 3 · unstable 0 · uptime 95s · script path dist/app.js · dist agencyDispatchRejectOf = agency-send-notify.js 2 · agency-send-worker.js 1 · onQueued = agency-send-worker.js 4 · estimatePrepaidSendCost = prepaid.js 2 · campaign-split.js 2 · 프론트 새 라벨 키 든 번들 1(dist/index.html 16:55:29) · 에러 로그 재시작 뒤 = 16:57:30 [demo-data] 7일 창 밖 안내 1(기존 종류) · 66 동기화 = 1026 정지 · 직원 시트 생략(1214 Harold) · 남은 = 다음 실제 예약 거절 때 담당자 문자 · 진행 기록 확인 · 폴라초이스 충전 뒤 시각 재지정(운영)

### C188-H1 · 한줄로 배포(같은 고객사 V 자동 묶음 입구 · 발송ID 해제 기록 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C188
- 단계: 한줄로 배포(설계서 §6 의 0 · 게이트웨이보다 먼저)
- 선행: Codex 설계 4R approve · 구현 한줄로 2R approve · tsc 0 · 단위 전체 · 실 PG 전체(1216 · 142파일 1320건 · bito-agent-autobind-1214.pg 포함) · 커밋(Harold · 경로 지정) · 배포 전 확인 셋(information_schema company_agent_ids · audit_logs 칸 · audit_logs 색인)
- 묶음: ★1216 Harold 「C190 끝나고 같이」 = C190 과 한 판(routes/companies.ts 에 C188 세 곳 · C190 여러 곳이 한 파일에 섞임 · STATUS-FEED · DEPLOY-LEDGER 도) · 순서 = C190-DDL-1 → 한 커밋(C188 한줄로 파일 전부 + C190 파일 전부) → push 관문 → 서버 배포 → 그 뒤 C188-S0(Q7) 부터 게이트웨이 · C188 한줄로 파일 = routes/bito-sync.ts · routes/companies.ts · utils/bito-sender-sync.ts · utils/audit-log.ts · utils/__tests__/bito-agent-autobind-1214.test.ts · bito-agent-autobind-1214.pg.test.ts · docs/2026-12-14-bito-console-reopen-design.md · -flow-ledger.md · docs/ROOT-LEDGER.md(R126 ~ R128) · companies.ts 만 따로 실으면 unbindCompanyAgentId 가 커밋에 없어 빌드가 깨진다
- 선행 결과: 2026-12-16 18:50 Harold 출력 · 배포 전 확인 셋 = company_agent_ids 칸 12개(id · company_id · agent_send_id · memo · created_at · billing_type · cost_per_sms · lms · mms · kakao · brand · brand_nonfriend) · audit_logs 칸 9개(action · target_type · target_id · details 있음) · 색인 = company_agent_ids_agent_send_id_key UNIQUE(agent_send_id) 있음(ON CONFLICT 대상) · audit_logs = pkey · idx_audit_logs_target(target_type, target_id) · idx_audit_logs_user
- 의미 바꿈: 예(게이트웨이가 보낸 같은 고객사 V 묶음에서 안 묶인 V 를 이미 묶인 회사 하나에 넣음 · 돈 칸 = 손 「추가」 빈 입력과 같음 · 회사 화면 발송ID 해제 때 감사 한 줄 · 응답 그대로 · 게이트웨이가 아직 안 보내면 동작 변화 0 · 미가입 · 직접발송 회사 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'autoBindBitoAgentGroups'(utils/bito-sender-sync.js 1 이상 · routes/bito-sync.js 1 이상) · 'unbindCompanyAgentId'(routes/companies.js 1 이상) · 에러 로그 재시작 뒤 새 줄
- 결과: 2026-12-16 19:57 배포 끝(C190-H1 · C192-H2 와 한 판 · ★1216 Harold 「네, 같이 올려」) · Harold 출력 = 커밋 3c024aee(148 files) · 45a1c63f(9 files) · push 21a39509..45a1c63f(pre-push 통과 · 그 전에 이쪽 단위 전체 929파일 15,409건 통과) · git pull Fast-forward 154 files(package.json 0) · 백엔드 build:safe 19:47 「[verify-dist] 통과 — .js 988개 문법 · 두 판 3952개 파일 일치」 · 프론트 build:safe(lazy 청크 64건 실존 · 비literal 동적 import 0) · loading=0 → pm2 restart targetup-backend --update-env · 53초 뒤 HEAD 45a1c63f · online · restarts 5 · unstable 0 · script path dist/app.js · dist grep autoBindBitoAgentGroups = utils/bito-sender-sync.js 2 · routes/bito-sync.js 1 · unbindCompanyAgentId = routes/companies.js 1 · 에러 로그 재시작 뒤 새 줄 = 19:57:17 [demo-data] 자사몰 합성 7일 창 밖 안내 1(17:06:51 재시작 때와 같은 글자 · 새 종류 0) · 66 동기화 = 1026 정지 · 남은 = C188-S0(Q7) → 게이트웨이 C188-G1 · G2

### C188-S0 · 배포 운영 읽기 Q7(한줄로 배포 뒤 · 게이트웨이 API 전)
- 카드: C188
- 단계: 운영 읽기(.65 게이트웨이 → .62 한줄로)
- 선행: C188-H1
- 기대: V 둘 이상 게이트웨이 고객사의 V 중 한줄로 company_agent_ids 에도 없고 해제 기록(audit_logs agent_id_unbind)도 없는 V = 0(1214 실측 = 게이트웨이 V 29개 전부 묶임) · 0 이 아니면 V 마다 사람이 정함(손 「추가」 또는 해제 기록 한 줄) → 다시 0
- 확인: 두 서버 출력
- 결과: 2026-12-16 20:2x · Harold 출력 · Q7 = 0 · .65(일꾼 AGENT_GROUPS_SQL 그대로 · 108 전 표만 읽음) = V 둘 이상 고객사 5 · V 14(R9002 V0005 · V0028 ~ V0031 / R9007 V0003 · V0004 / R9010 V0009 ~ V0011 / R9017 V0017 · V0026 / R9024 V0024 · V0025 = 1214 실측 2 와 같음) · .62 = 14 전부 company_agent_ids 에 회사 하나씩(고객사마다 같은 회사 · 이터널그룹 af887431 · 더화이트커뮤니케이션 b0ac6694 · 콜비서 21df87ba · 오직 b626a072 · 한국고용노동교육원 a94c7382) · 해제 기록 agent_id_unbind 0 · 안 묶이고 해제 기록도 없는 V = 0

### C188-G1 · 게이트웨이 마이그레이션 108(고객사 카카오 등록부 · 옮겨 담기 · 옛 표 얼리기)
- 카드: C188
- 단계: 게이트웨이 DB(엔진 · API 옛 판인 채)
- 선행: C188-S0 · 게이트웨이 커밋 · check.sh · pg-check.sh
- 선행 결과: 1216 12시 46분 ~ 13시 05분 로컬 · 커밋 전 작업 트리 = C188 + 1216 발급 창 보고 칸 + 이관 장치 109 · check.sh --pg = GW_PG_CHECK_OK(관리 API PG 31 · Go 8패키지 · 통과 2284 · 건너뜀 0) · check.sh 기본 = 2회 GW_CHECK_FAIL 둘 다 queue TestDispatcherStopCancelsNotifyBackoff(멈춤 기한 200ms · -p 16 에서 2 / 2 실패 · -p 4 에서 2 / 2 통과 · 단독 30 / 30 통과 · 1106 과 같은 부하 실패) → 1106 선례대로 GOFLAGS=-p=1 = GW_CHECK_OK(API 107 · Go 58패키지 FAIL 0 · 대시보드 게이트) · 커밋 뒤 내용이 바뀌면 다시 돌린다
- 기대: 새 표 둘 · 함수 둘(kakao_go_trim · kakao_row_sender_key) · 옛 표 행 = 새 표 행(고객사 단위) · 트리거 둘 · RAISE 0 · 실행 시각을 적음
- 확인: 적용 출력 · 행 수 대조
- 결과: 2026-12-16 21:03:54 적용(Harold 출력 · .65 · 게이트웨이 커밋 d0e3fa6 · 옛 엔진 · 옛 API 인 채) · BEGIN ~ COMMIT · PSQL_RC=0 · RAISE 0 · NOTICE 둘 = 얼리기 트리거 첫 생성(DROP IF EXISTS) · 옛 표 프로필 26 · 템플릿 연결 1,081 → 새 표 프로필 18 = 옛 표 고객사 단위 18 · 연결 647 = 647 · 얼리기 트리거 2 · kakao_row_sender_key 있음
- 되돌리기: 얼리기 트리거 둘 DROP(새 표는 남김 · 108 을 다시 적용하면 새 표를 비우고 옛 표에서 다시 옮김)

### C188-G1b · 게이트웨이 마이그레이션 109(이관 다리 표 둘 · 아이티앤 · 런소프트 이관 장치 · ★1216 Harold 「네, 같이 진행」 = C188 과 한 바이너리)
- 카드: C188
- 단계: 게이트웨이 DB(108 바로 뒤 · 바이너리 전)
- 선행: C188-G1
- 기대: 새 표 둘(legacy_relay_link · legacy_relay_report) · 인덱스 하나 · 행 0 · 기존 표 칸 · 제약 바뀜 0 · 행 없는 Agent = 이관 관문 · 중계 결과 전달 대상 0(종전 그대로)
- 확인: 적용 출력(SET · CREATE TABLE 둘 · CREATE INDEX) · 두 표 행 수 0
- 결과: 2026-12-16 21:04:32 적용(Harold 출력 · .65 · 108 바로 뒤 · 옛 엔진인 채) · SET · CREATE TABLE 둘 · CREATE INDEX · PSQL_RC=0 · links 0 · reports 0 · idx_legacy_relay_report_pending 있음
- 되돌리기: 하지 않는다(행 없는 표는 무해 · 109 머리 주석) · 한 Agent 관문 풀기 = 그 링크 행 DELETE
- 이번 배포에서 안 하는 것: 링크 행 · .58 다리 설치 · LEGACY_RELAY_INGEST_KEY · LEGACY_RELAY_INGEST_IPS(없으면 받는 문 401 · 403) · 네 Agent V 발송ID · 선불 미리 넣기 = 이관 날

### C188-S1 · 배포 운영 읽기 Q4 · Q5(108 뒤 · 바이너리 전)
- 카드: C188
- 단계: 운영 읽기(.65)
- 선행: C188-G1
- 기대: Q4 = 등록부가 새로 걸리는 계정의 최근 30일 키 중 고객사 사용 중 키에 없는 것 0 · 키 없는 접수 중 템플릿이 고객사 연결에 없는 건 0 / Q5 = 최근 30일 접수 있는 켜진 Agent 중 V 없음 · 보고 꺼짐 목록(F1 · 판정 기록) · Q4 가 0 이 아니면 여기서 멈춤
- 확인: 출력
- 결과: 2026-12-16 21시 · Harold 출력 · .65 · Q4 = 0(새로 등록부가 걸리는 발송계정 2 = 80 · 81 · 그 계정 최근 30일 카카오 접수 0 · q4a 0 · q4b 0) · Q5 = 30일 원장 Agent 묶음 세기는 120초 상한에 걸림(읽기만 · 바뀐 것 0) → 접속 이력(account_access_event · agent_id 인덱스)로 대용: 켜진 Agent 중 V 없음 · 보고 꺼짐 24 · 30일 안 정상 접속 7 = hanjul01 ~ 03 · hanjul-04(12-09 13:54 · 한줄로 자체 회선 = SMSQ 청구 · 보고 꺼짐이 정상) · api-unielux(12-16 10:15 · 오늘 접수 0) · bito-agent-01(12-09 13:54 · 오늘 접수 0) · api-gihoi-api-01(오늘 07:02 API 접수 3 · V 없음 · 보고 꺼짐 = 한줄로 청구 원장에 안 올라감 · F1 판정 기록 · 배포 멈춤 아님) · 나머지 17 = 접속 기록 없음(이관 전 itensms · runsoft · usung · betterlife · broadwave · callbiseo-1 · 2 · humusontest1) · 대용이라 「30일 접수」 기준 전수는 미검증

### C188-G2 · 게이트웨이 바이너리 → 관리 API → 대시보드(런북 §3-3 · §3-1 · §3-2 따로)
- 카드: C188
- 단계: 게이트웨이 배포
- 선행: C188-S1 · C188-G1b
- 기대: 엔진 = 고객사 등록부 읽기(108 없으면 기동 게이트가 막음) · 관리 API 고객사 등록부 주소 · 일꾼 둘 · 대시보드 고객사 상세 등록부 구역 · Agent 창 발송ID 입력 칸 0 · 발급 창 「한줄로 통계 보고」(기본 보고 안 함) · ★1216 이관 장치 = 엔진 이관 관문 · 중계 결과 전달(링크 행 0 = 대상 0) · 관리 API 받는 문 /api/legacy-relay/events(열쇠 ENV 없음 = 401)
- 확인: 런북 §4 새 PID ERROR 세기 · 관리 API 기동 · 대시보드 번들 · 일꾼 로그 「발송ID 묶음 보내기」 실패 줄 0 · 엔진 기동 로그 「legacy_relay_link 표 없음」 0 · 받는 문 401
- 결과(바이너리): 2026-12-16 21:13:51 GW_DEPLOY_OK gateway(Harold 출력 · d0e3fa6 · sha 27dc6bcd…be4d03bd · 백업 20261216-211351-gateway.DE2Gp8 · 교체 전 SENDING=0) · 새 PID 2240220 · 21:17:37 = ERROR 0 · WARN 둘 = 「결과 재전달 포기」(ohjic 16 · callbiseo-3 2 · 기존 장치 grpc_server.go:902 · 12-09 기동 때도 있음) · 「GW_INTERNAL_API_KEY 비어 있음」(기존 설정 경고 · 12-09 도 있음) · 「legacy_relay_link 표 없음」 0 · 9443 · 9444 · 규격연동 입구 = 새 PID · Agent 다시 붙음 15 · 안 붙은 것 = itensms03(12-15 14:36 부터 끊김 · 교체 전부터)
- 결과(관리 API): 2026-12-16 21:25:58 ~ 21:26:19 GW_DEPLOY_OK api 9줄(Harold 출력 · 「네, 진행」 뒤 · 배포 전 REST 접수 = api-proware 10분 119 · api-rabd-api-01 4 · legacy-relay.js 신규 생성 · STOP 0 · 백업 20261216-212558 ~ 212616) · 새 PID 2241366 · 21:43:47 = 오류 · 실패 줄 0 · 발신번호 거울 일꾼 실패 줄 0 · 템플릿 일꾼 정보 줄 둘(V0027 unmapped · V0006 agent_inactive) · health ok db connected · 받는 문 401 · nginx /api 502 = 21:25 ~ 21:27 사이 2건
- 결과(대시보드): 2026-12-16 21:49:05 GW_DEPLOY_OK dashboard(Harold 출력 · manifest 573ab2f525fe · 파일 54 · 백업 20261216-214905/dist) · 뒤 확인 = 관리 API 502 1건 = api-proware(175.117.144.149) 21:26:10 POST /api/v1/messages(commercialization.js 재기동 구간 · 같은 출발지 21:26 ~ 21:27 = 200 26 · 201 12 · 계속 보냄 · 그 1건을 다시 보냈는지 = 미검증) · 다른 1건 = 21:26:08 Agent heartbeat(다음 주기 재전송) · 템플릿 일꾼 V0027 unmapped · V0006 agent_inactive = 12-01 뒤 옛 프로세스에도 7 · 8회 = 기존 상태 · 업로드 폴더 /home/invito/gw1216 지움(UPLOAD_CLEAN)
- 배포 파일(관리 API 9 · 의존 순서): services/kakao-sender-registry.js · services/pay-cust-id.js · routes/kakao-sender-profiles.js · routes/onboarding.js · routes/commercialization.js · workers/hanjul-sender-sync-worker.js · workers/hanjul-template-sync-worker.js · routes/legacy-relay.js(--create) · server.js
- 되돌리기: 얼리기 트리거 DROP → API 옛 판 → 바이너리 옛 판 · 108 뒤 새 표 편집분은 되돌린 뒤 다시 넣음

### C190-DDL-1 · 브랜드 학습 사용자별 값 표(설계서 docs/2026-12-16-brand-basic-info-per-user-design.md §5-1) · ★ 코드 배포 전
- 카드: C190
- 단계: DDL
- 선행: 없음(새 표 하나 · 옛 코드는 이 표를 모른다 · 칸 길이 = companies.brand_name varchar(100) · industry_code varchar(30) 와 같음 · 덤프 예외 Q-A0 = t_tpl_closed information_schema 출력)
- 의미 바꿈: 아니오(빈 표 · 새 코드 읽기 = 사용자 값 없음 → 회사 값 = 지금 값과 같음 · 표가 없을 때 새 코드 읽기 = 회사 값 · 사용자 값 저장 = 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, character_maximum_length, is_nullable FROM information_schema.columns WHERE table_name = 'user_brand_profiles' ORDER BY ordinal_position;
- 확인: 칸 7줄(user_id uuid NO · company_id uuid NO · brand_name varchar 100 · industry_code varchar 30 · contact jsonb · sns jsonb · updated_at timestamptz NO)
- 결과: 2026-12-16 18:51 Harold 출력 · 표가 이미 있었음(NOTICE already exists, skipping · 먼저 만든 시각 · 주체 미확인) · 칸 7줄 = 기대와 같음 · 행 0 · 18:52 제약 대조 = PRIMARY KEY (user_id, company_id) · FK company_id → companies(id) ON DELETE CASCADE · FK user_id → users(id) ON DELETE CASCADE · updated_at 기본 now() = DDL 블록과 같음

> C190-DDL-1 · 코드 배포 전 · 새 표 하나 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음) · 지우려면 DROP TABLE user_brand_profiles(사용자가 넣은 값이 사라짐)

```sql ddl:C190-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS user_brand_profiles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  brand_name varchar(100),
  industry_code varchar(30),
  contact jsonb,
  sns jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_id)
);
```

### C190-S0 · 배포 전 운영 읽기 Q-A1 · Q-A2(계정 단계 정산 사업자 빈 칸 · 직원 시트 계정)
- 카드: C190
- 단계: 사전(.62 읽기)
- 선행: 없음
- 기대: Q-A1 = 계정 단계 정산 사업자(billing_contacts user_id 있음 · 사업자번호 있음) 중 상호 · 대표자 · 주소가 빈 계정 0(있으면 배포 전에 슈퍼관리자 정산 탭에서 채운다 · 설계서 §9) / Q-A2 = c7c97996 관리자 아이디 · sgbaek 계정 사업자 유무(직원 시트 3 · 9번 문장이 갈린다)
- 확인: 두 서버 출력
- 결과: 1216 Harold 출력 · Q-A1 = 계정 단계 정산 사업자 4계정(bb1fc50b kumkang2 · dcee2110 cdfasms123 · pdfasms123 · ydfasms123) 상호 · 대표자 · 주소 빈 칸 0 = 막힘 없음 · Q-A2 = c7c97996 관리자 아이디 mobile · sgbaek = user_type user · 계정 사업자 없음 = 직원 시트 3 · 9번 문장 = 회사 사업자 문장 그대로

### C190-H1 · 한줄로 배포(C189 다시 켜기 정한 시각 + C190 브랜드 계정마다 + C191 대행 겹침 확인 · C188-H1 과 한 판 · 백엔드 + 프론트 · DDL = C190-DDL-1 · ENV 0)
- 카드: C189 · C190 · C191
- 단계: 한줄로 배포
- 선행: C190-S0 · C190-DDL-1 · Codex 설계 C189 5R · C190 8R approve · 구현 6R approve 1216(gpt-6.3-astra · high · 하위 0 · 로그 대조 끝) · tsc 0 · 0 · 단위 전체 927파일(실패 = 다른 트랙 viral-1207 3건뿐) · 실 PG 전체 144파일 통과(도장) · C191 = Codex 설계 5R · 구현 5R approve 1216(gpt-6.3-astra · high · 하위 0 · 로그 대조 끝) · 실 PG agency-overlap-1216 14건 · 실 PG 전체 146파일 1,368건(도장) · 대행 단위 44파일 703건 · 변이 O1 ~ O20 · C1 ~ C6 · D1 ~ D3 · E1 ~ E3 · 커밋(Harold · 경로 지정 · C188 한줄로 파일과 한 커밋 · 목록 = C188-H1 묶음 칸)
- 의미 바꿈: 예(C189 = 멈춘 여정 다시 켜기에 지난 실행이 있으면 「지금 보내기 / 정한 시각에 보내기」 · 값 없음 = 지금 동작 그대로 / C190 = 일반 사용자 계정의 브랜드명 · 업종 · 연락처 · 킷 = 그 계정 값 · 사업자 칸 = 관리자만 · 막혀도 나머지 저장 · 사용자 값 없음 = 회사 값 · 옛 PUT /settings = 409 · 미가입 · 직접발송 회사 = 사용자 값 없으면 변화 0 / C191 = 대행 접수 승인 때 같은 날 받는 분이 절반 이상 겹치는 다른 살아 있는 접수가 있으면 고른 것 없이는 409 · 겹침 없는 접수 = 그대로 · 옛 화면은 겹침 건 승인이 409 → 새로 고치면 새 화면)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload(원장 계산대로)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'parseResumeTiming'(utils/journey-resume.js 1 이상) · 'saveBrand'(utils/brand-scope.js 1 이상 · routes/companies.js 1 이상) · C188-H1 확인 줄 · 프론트 번들 grep '정한 시각에 보내기' 1 이상 · C191 = dist grep 'agencyOverlapGate'(utils/agency-send-overlap.js · utils/agency-send-approve.js · utils/agency-send-change.js 각 1 이상) · 프론트 번들 grep '같은 분들께 두 번 나갈 수 있어요' 1 이상 · 에러 로그 재시작 뒤 새 줄 · 배포 뒤 첫 정한 시각 다시 켜기 때 옮긴 실행 수 = 답 kept(운영 읽기)
- 결과: 2026-12-16 19:57 배포 끝(C188-H1 · C192-H2 와 한 판 · 공통 줄 = C188-H1 결과) · dist grep parseResumeTiming = utils/journey-resume.js 2 · saveBrand = utils/brand-scope.js 4 · routes/companies.js 1 · agencyOverlapGate = utils/agency-send-overlap.js 2 · utils/agency-send-approve.js 1 · utils/agency-send-change.js 1 · 프론트 번들 「같은 분들께 두 번 나갈 수 있어요」 든 파일 1 · 「정한 시각에 보내기」 든 파일 0(소스 = utils/journey-credit-copy.ts:61 시각 값을 앞에 붙인 템플릿 글자 · 같은 파일 고정 문장 넷 「정한 시각에 이어 가기」 · 「다시 켰어요. 예정 시각이 지난 고객은」 · 「멈춘 동안 예정 시각이 지난 고객이 있어요」 · 「지금 보내면 다음 단계도 오늘 이 시각부터」 각 1 = 화면 파일 실림) · 남은 = 직원 시트(C189 · C190 · C191) · 배포 뒤 첫 정한 시각 다시 켜기 때 답 kept(운영 읽기)

### C192-H1 · 한줄로 배포(Team 한줄로 제안 페이지 · 켠 업체 헤더 메뉴 · psy5868 사무실 IP 제한 · 열람 기록 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C192
- 단계: 한줄로 배포(C188-H1 · C190-H1 보다 먼저 따로 · 1216 Harold 「네, 그렇게 진행」)
- 선행: Codex 4R approve 1216(gpt-6.3-astra · high · 하위 0 · 로그 대조 끝) · tsc 0 · 0 · team-pitch-1216 16건 · 실 PG 전체 145파일 1,354건(도장) · pg-test-stamp 158 · root-ledger 외 셋 560 · viral-1207 시험 날짜 고정(시험만 · 31 통과) · 단위 전체(push 관문과 같은 npm test) · 커밋(Harold · 경로 지정 · root-ledger.test.ts · docs/ROOT-LEDGER.md = C188 ~ C191 덩어리라 뺌 · 내 줄은 그 묶음 커밋에 같이 · watch-alert.ts 에 1211 기한 없음 상수가 섞여 1211 세 파일 함께)
- 의미 바꿈: 예(슈퍼관리자 고객사 관리 「제안 메뉴 켜기 · 끄기」 · 켠 업체 헤더에 「Team 한줄로」 · psy5868 = 사무실 IP(WATCH_OFFICE_IPS) 또는 「외부 IP 허용」 켬일 때만 · 끌 때까지 유지 · 자동 닫힘 없음 · 1분 한 번 쓰는 주소 · 그 IP 만 · 열람 = audit_logs team_pitch_open · 설정 = team_pitch_setting · 감시 기록 화면 맨 위 · 제한 계정이 사무실 밖에서 열면 대표 번호 문자 · 켠 업체 0 = 메뉴 0 = 지금 화면 그대로 · 미가입 · 직접발송 회사 변화 0 · 설정 파일 = ~/pitch-pages/team-pitch-settings.json · 없으면 빈 설정)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload(원장 계산대로 · ENV 0)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'openTeamPitchView'(utils/team-pitch.js 1 이상 · routes/team-pitch.js 1 이상) · 'teamPitchAccess'(utils/team-pitch.js 1 이상) · 'team-pitch/view'(app.js 1 이상) · 프론트 번들 grep '제안 메뉴 켜기' 1 이상 · 'team-pitch-menu-recheck' 1 이상 · 에러 로그 재시작 뒤 새 줄 · /api/team-pitch/menu 비로그인 = 401
- 결과: 2026-12-16 17:0x 배포 끝 · Harold 출력 = 실 PG 146파일 통과(도장 16:28 · 로컬 · C191 세션이 16:10 · 16:19 고친 뒤 다시 찍음) · 커밋 21a39509(50 files · 경로 지정 · root-ledger.test.ts · docs/ROOT-LEDGER.md 뺌) · push 0aa1f2b0..21a39509(pre-push 929파일 15,399건 통과) · git pull Fast-forward 50 files(package.json 0) · 백엔드 build:safe 17:02 「[verify-dist] 통과 — .js 986개 문법 · 두 판 3944개 파일 일치」 · 프론트 build:safe(lazy 청크 64건 실존 · 비literal 동적 import 0) · loading=0 → pm2 restart targetup-backend --update-env ✓ · 39초 뒤 HEAD 21a39509 · online · restarts 4 · unstable 0 · script path dist/app.js · dist openTeamPitchView = utils/team-pitch.js 2 · routes/team-pitch.js 2 · teamPitchAccess 5 · app.js team-pitch/view 1 · 프론트 번들 「제안 메뉴 켜기」 든 파일 1 · 'team-pitch-menu-recheck' 든 파일 0(난독화 stringArray threshold 0.5 · base64 로 바뀐 것으로 보임 · 미검증 · 메뉴 동작은 C192-G1 화면 확인으로 본다) · menu 비로그인 401 · 설정 파일 0(아직 켠 업체 없음 = 빈 설정) · 에러 로그 마지막 줄 = 13:48:14 express 스택(재시작 전 · 재시작 뒤 새 줄 0) · 66 동기화 = 1026 정지

### C192-G1 · Team 제안 페이지 파일 올리기(서버 ~/pitch-pages/team-pitch.html)
- 카드: C192
- 단계: 서버 파일(PC → .62 scp · 코드 배포와 따로 · 재시작 0)
- 선행: C192-H1
- 기대: 로컬 scratch/team-pitch/team-pitch.html(18.5MB · 1216 14:42 빌드 · SHA256 7786f39c2e6ec8805abf86907d7cceaa187e54cde8c2ac9a633070d0fe20e32e) = 서버 파일 해시 같음 · 권한 = administrator · 켠 업체 0 인 동안은 아무도 못 연다(메뉴 0)
- 확인: 서버 sha256sum · ls -l · 슈퍼관리자에서 시험 업체 하나 켜고 그 계정으로 메뉴 → 새 창 열림 · 감시 기록 맨 위 열람 한 줄 · 다시 끔
- 결과: 2026-12-16 17:08 올림 · Harold 출력 = scp 100% 18MB · 서버 sha256 7786f39c2e6ec8805abf86907d7cceaa187e54cde8c2ac9a633070d0fe20e32e(로컬과 같음) · 19365057 bytes · administrator · 화면 확인 = 대기

### C192-G2 · Team 제안 페이지 새 가격표 올리기(서버 ~/pitch-pages/team-pitch.html)
- 카드: C192
- 단계: 서버 파일(PC → .62 · 코드 배포와 따로 · 재시작 0)
- 선행: C192-G1
- 기대: 로컬 scratch/team-pitch/team-pitch.html(SHA256 724a2646d8cddee888b9741695ecd5e52a20048fb49c740700fcce8cd5035486 · 19361504 bytes) = 서버 파일 해시 같음 · 가격 = 기본 20 · 전부 500 · 패키지 할인 없음 · 첫 한 달 무료에서 바이럴만 뺌
- 확인: 서버 sha256sum · stat · 켠 업체 계정으로 메뉴 → 가격 칸
- 결과: 2026-12-31 10:00:31 올림 · Harold 출력 = 100% 18MB · 서버 sha256 724a2646…5486(로컬과 같음) · 19361504 bytes · Codex 2R approve · 되돌릴 옛 판 = 로컬 scratch/team-pitch/team-pitch-1216.html(d4f0dc6c…) · 화면 확인 = 대기

### C192-H2 · 한줄로 배포(Team 제안 페이지 감시 셋 · 막힌 시도 기록 · 문자 · 페이지 저장 · 인쇄 · 복사 막기 · 시도 기록 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C192
- 단계: 한줄로 배포(1216 Harold 「감시는 완벽해야한다」 → 「셋 다 만들어」 · 페이지 파일 다시 올리기 0 = 서버가 내줄 때 끼움)
- 선행: C192-H1 · ★1216 Harold 「네, 같이 올려」 = C188 ~ C191 묶음(3c024aee · C190-DDL-1 끝)과 한 push · 한 배포(C188-H1 · C190-H1 과 같은 pull · 같은 재시작) · Codex 4R approve 1216(gpt-6.3-astra · high · 하위 0 · 로그 대조 = 네 스레드 high · 하위 스레드 0) · tsc 0 · 0 · team-pitch-1216 26건 · 실 PG 전체 통과(도장 1216 18시대) · root-ledger 497 · audit-action-labels · team-proxy · pg-test-stamp 통과 · 실제 페이지에 보호 끼워 크롬 확인(head 첫 자식 = 보호 글자 · 스크립트 · body 첫 자식 = 덮개 · 우클릭 · 복사 · Ctrl+S · Ctrl+P · Ctrl+U · F12 막힘 + 신호 = 서버가 넣은 신호 주소 · 보통 키 그대로 · 사진 틀 워터마크 · 인쇄 = 안내 한 줄 · 콘솔 오류 0) · 단위 전체(push 관문) · 커밋(Harold · 경로 지정)
- 의미 바꿈: 예(주소 = 서명 값(JWT · JWT_SECRET 파생 키 · 누구 · 받은 IP · 1분) · 배포 전에 받은 32자 주소는 배포 뒤 안 열림(1분짜리 · 메뉴 다시 누르면 됨) · 막힌 시도 = audit_logs team_pitch_blocked(다른 IP 에서 주소 사용 · 이미 쓴 주소 · 시간 지난 주소 · 사무실 밖 · 꺼진 업체) · 페이지 안 시도 = team_pitch_signal(POST /api/team-pitch/view/주소/signal/종류 · 연 사람에게 · 204) · 문자 = 제한 계정만(다른 IP 주소 사용 · 사무실 밖 시도 · 시도 10분 3번) · 다른 업체 = 기록만 · 내주는 페이지에 워터마크 두 겹 · 인쇄 = 안내만 · 글 선택 · 우클릭 · 저장 · 소스 보기 · 복사 막기(head 맨 앞) · 감시 기록 표 「무엇」 칸 · 「문자 대상」 표시 · 정상 열람 흐름 그대로 · 켠 업체 0 = 지금 화면 그대로)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload(원장 계산대로 · ENV 0)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'recordTeamPitchBlocked'(utils/team-pitch.js 1 이상 · routes/team-pitch.js 1 이상) · 'guardTeamPitchPage' · 'readTeamPitchTicket'(utils/team-pitch.js 1 이상) · POST /api/team-pitch/view/a.b.c/signal/save = 404 · 에러 로그 재시작 뒤 새 줄 · C192-G1 화면 확인 때 감시 기록 표 「무엇」 칸 · 우클릭 한 번 = 「시도 · 우클릭」 한 줄
- 결과: 2026-12-16 19:57 배포 끝(C188-H1 · C190-H1 과 한 판 · 공통 줄 = C188-H1 결과) · 커밋 45a1c63f(9 files · 경로 지정 · 메시지 = scratch/c192-h2-commit.txt) · dist grep recordTeamPitchBlocked = utils/team-pitch.js 3 · routes/team-pitch.js 2 · guardTeamPitchPage = utils/team-pitch.js 5 · readTeamPitchTicket = utils/team-pitch.js 3 · POST 127.0.0.1:3000/api/team-pitch/view/a.b.c/signal/save = 404 · 남은 = C192-G1 화면 확인(감시 기록 표 「무엇」 칸 · 우클릭 한 번 = 「시도 · 우클릭」 한 줄)
### C193-DDL-1 · 배포 앞 · 경보 아침 묶음 표(설계서 docs/2026-12-17-alert-digest-design.md §7)
- 카드: C193
- 단계: DDL
- 선행: 없음(새 표 하나 · 옛 코드는 이 표를 모른다 · 쿨다운 표 system_alert_state 는 그대로)
- 의미 바꿈: 아니오(빈 표 · 새 코드는 표가 없으면 예전처럼 바로 보내고 「아침 묶음 표가 없어」 경보 한 통)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'system_alert_digest' ORDER BY ordinal_position; · SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'system_alert_digest';
- 확인: 칸 10줄(id bigint NO · dedup_key text NO · kind text NO · company_id uuid YES · subject text NO · body text NO · hits integer NO · first_at timestamptz NO · last_at timestamptz NO · sent_at timestamptz YES) · 색인 둘(system_alert_digest_pkey · uq_system_alert_digest_pending … WHERE (sent_at IS NULL))
- 결과: 2026-12-17 21:48 Harold 실행(.62 · 한 줄 -c 셋) · SET · CREATE TABLE · CREATE INDEX · 칸 10줄 기대 그대로(company_id · sent_at 만 YES · 시각 셋 = timestamp with time zone) · 색인 둘(system_alert_digest_pkey · uq_system_alert_digest_pending … WHERE (sent_at IS NULL))

> C193-DDL-1 · 배포 앞 · 새 표 하나 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음) · 지우려면 DROP TABLE system_alert_digest(보내기 전 묶음 줄이 사라짐)

```sql ddl:C193-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS system_alert_digest (
  id bigserial PRIMARY KEY,
  dedup_key text NOT NULL,
  kind text NOT NULL,
  company_id uuid NULL,
  subject text NOT NULL,
  body text NOT NULL,
  hits integer NOT NULL DEFAULT 1,
  first_at timestamptz NOT NULL DEFAULT now(),
  last_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_system_alert_digest_pending ON system_alert_digest (dedup_key) WHERE sent_at IS NULL;
```

### C193-G1 · 공용 입구 · 비토 감시 다시 설치(root · scripts/ops-alert.sh → /usr/local/bin/ops-alert · 메일만 갈래 · scripts/agent-watchdog/agent-watchdog.js → /opt/bito-watchdog/ · 매일 요약 = 아침 묶음)
- 카드: C193
- 단계: 서버 파일(.62 root · 코드 pull 뒤 · 백엔드 재시작 전)
- 선행: C193-H1 의 pull(스크립트가 서버 저장소에 있음) · C193-DDL-1
- 의미 바꿈: 예(OPS_ALERT_CHANNELS 가 없으면 지금처럼 문자 + 메일 · mail 이면 메일만 · 다른 스크립트 부름 그대로 / 비토 감시 = systemd 가 /opt/bito-watchdog/agent-watchdog.js 를 돌림(저장소 아님 · 1025 감시 설계서 §11 · pull 만으로는 안 바뀜) · 매일 요약만 alert-digest-add.sh 로 · 넣기 실패면 예전처럼 ops-alert · 감시 장애 · 유닛 경보 그대로)
- 기대: root install -m 755 /home/administrator/targetup-app/scripts/ops-alert.sh /usr/local/bin/ops-alert · root install -m 644 /home/administrator/targetup-app/scripts/agent-watchdog/agent-watchdog.js /opt/bito-watchdog/agent-watchdog.js · 각 두 파일 sha256 같음(감시는 다음 회차 1분부터 · 유닛 · 설정 변경 0)
- 확인: sha256sum 두 쌍 같음 · grep -c OPS_ALERT_CHANNELS /usr/local/bin/ops-alert 1 이상 · grep -c digestAdd /opt/bito-watchdog/agent-watchdog.js 1 이상 · systemctl status bito-agent-watchdog.timer active · 다음 회차 뒤 journalctl -u bito-agent-watchdog 새 오류 0
- 결과: 2026-12-17 22:06 Harold 실행(.62 root · b18d497a pull 뒤) · 옛 두 파일 = /usr/local/bin/ops-alert.bak-1217 · /opt/bito-watchdog/agent-watchdog.js.bak-1217 · 설치 끝 · 같음 셋(ops-alert · agent-watchdog.js · judge.js 는 원래 같음) · OPS_ALERT_CHANNELS 3 · digestAdd 3 · timer active

### C193-H1 · 한줄로 배포(경보 정리 A안 · 등급 · 아침 묶음 · 비토 템플릿 연결 오탐 · 셸 감시 둘 · 백엔드만 · DDL = C193-DDL-1 · ENV 0)
- 카드: C193
- 단계: 한줄로 배포(C193-DDL-1 먼저 · pull 뒤 C193-G1 · 그 뒤 백엔드 빌드 · 재시작)
- 선행: C193-DDL-1 · C193-G1 · Codex 구현 리뷰 approve · tsc 0 · 시험(아래 결과에) · 커밋(Harold · 경로 지정)
- 의미 바꿈: 예(정보성 경보(등급 digest · utils/alert-level.ts) = 문자 0 · KST 09:10 이후 아침 메일 한 통 · 급함 · 감시 문자 = 그대로 · 비토 템플릿 자동 연결 = 중계 이관 등록부(한줄로 키 맞음 0)의 키 다름은 기록만 · 보안 감시 · 비토 감시 매일 요약 = 아침 묶음 · 표가 없으면 예전처럼 바로 · 미가입 · 직접발송 회사 = 발송 · 정산 경로 변화 0)
- 기대: OPS §2-2 = pull → C193-G1(root) → 백엔드 build:safe → 적재 0 한 줄 restart(프론트 변경 0)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'enqueueDigest'(utils/alert-digest.js 1 이상 · utils/system-alert.js 1 이상) · 'alertLevelOf'(utils/alert-level.js · utils/system-alert.js) · 'foreignRegistryPairs'(utils/bito-template-sync.js) · 에러 로그 재시작 뒤 새 줄 · 다음 날 09:10 뒤 메일함 「[한줄로 아침 알림]」 한 통 · journalctl -t ops-alert 에 「문자 건너뜀: 채널(mail)」
- 결과: 2026-12-17 22:07 배포(커밋 b18d497a · 20 files · 경로 지정 · 메시지 = scratch/c193-commit.txt · 1216 문서 커밋 2개 같이 push) · pull 45a1c63f..b18d497a · [verify-dist] 통과(.js 991 · 3964 파일 일치) · loading=0 · pm2 reload · online · restarts 6 · dist grep enqueueDigest = alert-digest.js 2 · system-alert.js 1 · alertLevelOf = alert-level.js 2 · system-alert.js 1 · foreignRegistryPairs = bito-template-sync.js 4 · system_alert_state digest:2026-12-17 = 22:07:50(첫 회차 · 묶음 0 · 메일 0 = 타이머 · 공용 입구 둘 다 산 증거) · system_alert_digest 대기 0 · 재시작 뒤 에러 로그 새 오류 0 · 비토 감시 새 판 22:07 · 22:08 네 유닛 정상 · 남은 = 1218 09:10 뒤 「[한줄로 아침 알림]」 메일 한 통 · 정보성 문자 0

### C193-GW1 · 게이트웨이 배포(대량 실패 = 실패율 · bito-gateway web/api/services/alert-worker.js · 대시보드 AlertSettingsPage 단위 · 규칙 7 기준 50 → 10)
- 카드: C193
- 단계: 게이트웨이(.65 · 밤 · 관리 API 재시작 = 고객 API 수 초 끊김 · 게이트웨이 런북대로)
- 선행: Codex 구현 리뷰 approve · 게이트웨이 시험 · 커밋(Harold · 게이트웨이 저장소)
- 의미 바꿈: 예(mass_failure = 창 안 실패율 ≥ 규칙 threshold % 그리고 실패 ≥ 50건 · 규칙 7 threshold 를 10 으로 같이 바꾼다 · 바꾸기 전 기준 50 이 % 로 읽히면 실패율 50% 이상에서만 울림 = 바꾸기 전까지 더 조용함)
- 기대: 게이트웨이 반영 뒤 .65 psql = UPDATE alert_rule SET threshold = 10, updated_by = 'alert-1217', updated_at = now() WHERE id = 7 AND condition_type = 'mass_failure';
- 확인: SELECT id, condition_type, threshold FROM alert_rule WHERE id = 7 → 10.00 · 많이 보내는 시간대 지난 뒤 alert_event type mass_failure 새 줄 0
- 결과: 2026-12-17 22:18 ~ 22:21 배포(게이트웨이 커밋 73f21cd · 4 files · 메시지 = targetup scratch/c193-gw-commit.txt) · 게이트 GW_CHECK_OK · GW_PG_CHECK_OK(2,284 · 건너뜀 0) · 올리기 전 REST 접수 = api-proware 10분 151건 → Harold 「지금 올려」 · api = GW_DEPLOY_OK api(alert-worker.js · 백업 deploy-backups/20261217-221826 · 22:18:26 ~ 28 · 새 PID 2346575) · 22:18 ~ 22:19 /api 502 0 · /api/v1 200 3 · 201 1 · dashboard = build.sh 54 files manifest d2bc2c26effc · OK 54 · 파일 54 · GW_DEPLOY_OK dashboard(백업 deploy-backups/20261217-222056/dist) · 22:20 ~ 22:21 502 0 · 규칙 7 UPDATE 1 → threshold 10.00 · window 5 · updated_by alert-1217 · 22:21 관리 API 새 PID 오류 0(교체 3분 뒤) · 업로드 폴더 둘 지움 · push d0e3fa6..73f21cd(65 bare · 테일스케일 주소 100.98.116.90 · origin 공인 IP 는 출장지에서 막힘 대비 · 노트북 origin/main 추적 표시는 옛 값) · 남은 = 많이 보내는 시간대 지난 뒤 alert_event mass_failure 새 줄 0 · 66 동기화

### C195-H1 · 한줄로 배포(영상 모델 고르기 · 모델 표 17명 · 공개 그림 길 · 영상 스튜디오 · 숏츠 CF 모델 칸 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C195
- 단계: 한줄로 배포(Team T19 보다 먼저 · 설계서 docs/2026-12-19-c195-video-model-select-design.md §8)
- 선행: Codex 구현 리뷰 approve(3R · 1219) · tsc 0 · 0 · 시험(아래 결과에) · 실 PG 도장(1219 20:36 · 147파일 1,373건) · 커밋(Harold · 경로 지정 · 그림 폴더 assets/video-cf/models 50장 같이)
- 의미 바꿈: 예(견적 응답 form.models(공개 칸만) · 공개 그림 길 GET /api/video-cf/models/:id/:kind(card | view · 인증 앞) · 의뢰 brief.model(없음 = 지금 그대로 Ms.한줄 · 모르는 id = 거절 · 미성년 × 피부과 = 거절) · 대본 plan.model(기본 아닌 모델만) · 모델만 바꾸면 PLAN_MODEL 잠금 · 시안 접수 = 고른 모델 시트 해시가 틀리면 VIDEO_NOT_READY · 모델 안 고른 일 = 엔진 글 · 시트 · 검사 글자 그대로 · 발송 · 정산 경로 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 restart
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'CF_MODELS'(utils/video-cf-models.js 1 이상) · assets/video-cf/models 파일 50 · 서버 안에서 curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/video-cf/models/sera/card = 200 · 없는 id = 404 · 화면 = 영상 스튜디오 「모델」 카드 · 모델 창 17명 · 기본 시안 흐름 그대로 · 견적의 ready(U5)
- 결과: 2026-12-19 배포(커밋 1a7a8c38 · 65 files · 경로 지정 · pre-push 단위 15,499건 통과 · push 8e2cfa50..1a7a8c38) · pull b18d497a..1a7a8c38 Fast-forward 67 files · package.json 0 · 백엔드 build:safe 21:24 = [verify-dist] 통과(.js 992 · 두 판 3968 파일 일치) · 프론트 build:safe = 빌드 성공(lazy 청크 64 · 비literal 0) · loading=0 → pm2 restart targetup-backend --update-env(원장 restart-env = 대기 ENV 항목 때문 · C195 새 env 이름 0) · online · 재시작 뒤 6분 uptime 6m · unstable 0 · HEAD=1a7a8c38 · dist CF_MODELS 4 · 그림 파일 50 · node 해시 = 모델 17 · 해시 맞음 51 · 틀림 0 · 그림 길 sera/card 200 · ms-hanjul/view 200 · nobody/card 404 · sera/sheet 404 · 프론트 dist css mh-mcard 1 · 재시작 뒤 에러 로그 = C195 무관 둘([Woo Sync] iroirotokyo.net 연결 실패 = 재시작 전 21:41 에도 · [demo-data] 합성 자사몰 안내) · 남은 = 화면 확인(Harold 국외 출장 중 = hanjul.ai 국외 차단 · 귀국 뒤) · U1 ~ U5

### C196-H1 · 한줄로 배포(맞춤 제안 영상 쪽 예시 CF 고르기 · 세라 숨김 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C196
- 단계: 한줄로 배포(Team 변경 0 · 설계서 docs/2026-12-19-c196-pitch-cf-choice-design.md §8)
- 선행: Codex 구현 리뷰 approve(2R · 1219 · gpt-6.3-astra · high · 하위 0 · 로그 대조) · backend tsc 0 · frontend tsc 0 · 단위 전체 933파일 15,506건 · 커밋(Harold · 경로 지정 · 영상 두 편 packages/backend/assets/pitch-cf 같이)
- 의미 바꿈: 예(맞춤 제안 발급 화면 = 화장품 · 의류 틀에 「영상 쪽 예시 CF」 칸 · 초안 draft.json 의 cf · 판 = 고른 후보 id + 파일 해시(배포 전에 본 미리보기 판은 배포 뒤 409 = 미리보기 다시) · 고르지 않은 초안 = 지금과 같은 영상 바이트 · 이미 발급한 주소 = 파일 그대로 · 세라 = 모델 창 · 한빛 모델 표 · 공개 그림 길 · 새 의뢰에서 빠짐(이미 접수한 세라 일 · 그 완성 = 그대로) · 공통 Team 제안 · 영상 스튜디오 예시 변경 0 · 발송 · 정산 경로 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 restart
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'pitchCfChoices'(utils/pitch-cf.js 1 이상) · assets/pitch-cf 파일 2 · 서버 안에서 curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/video-cf/models/sera/card = 404 · jian/card = 200 · 화면 = 맞춤 제안 주소 → 화장품 틀 시작 = 「영상 쪽 예시 CF」 카드 둘 · 요식업 = 칸 0 · 영상 스튜디오 모델 창 16명(세라 0)
- 결과: 2026-12-20 07:3x ~ 07:4x 배포(Harold · 일본에서 테일스케일 · 커밋 5b2fd69e · 19 files · 경로 지정 · pre-push 단위 933파일 15,506건 통과 · push 1a7a8c38..5b2fd69e) · pull Fast-forward 19 files · package.json 0 · 백엔드 build:safe 07:38 = [verify-dist] 통과(.js 993 · 두 판 3972 파일 일치) · 프론트 build:safe = 빌드 성공(lazy 청크 64 · 비literal 0) · loading=0 → pm2 restart targetup-backend --update-env(원장 계산 restart-env · 새 env 이름 PITCH_DIR = 시험 파일 줄 · 서버 코드에 이미 있음 · 새 값 0) · online · restarts 2 · unstable 0 · HEAD 5b2fd69e · assets/pitch-cf 2 · dist pitchCfChoices 4 · 후보 beauty 2/2 · fashion 2/2 · food · commerce · derma 1/1(해시 맞음) · cfModelCards 16명 · 세라 없음 · sera/card 404 · jian/card 200 · 에러 로그 재시작 뒤 새 줄 0(00:02 [demo-data] 평소 줄뿐) · Team = 모델 목록을 한줄로 견적 form.models 로 받음(video.ts:260 · VideoPanel.tsx:379 · 세라 고정 목록 0 · 캐시 0) → Team 배포 0 · 남은 = 화면 확인(Harold 귀국 뒤 · 발급 화면 화장품 틀 영상 카드 둘 · 요식업 칸 0 · 모델 창 16명)

### C197-H1 · 한줄로 배포(영상 여러 모델 × 여러 상품 · 출연 · 짝 · 사진 읽기 · 다시 만들기 되살리기 · 백엔드 + 프론트 · DDL 0 · ENV 1 = VIDEO_CF_ENGINE_MODEL)
- 카드: C197
- 단계: 한줄로 배포(Team T20 보다 먼저 · 설계서 docs/2026-12-20-c197-video-multi-cast-design.md §8)
- 선행: Codex 구현 3R approve(1220 끝) · 실측 중 고침 Codex 4R · 5R · 6R approve · U1 유료 실측 끝(1220 · Harold 「해피완으로 하자」 · 해피완 다섯 편 통과 · 225.75 크레딧) · R9 한 명 × 상품 둘 열기(soloProducts 2 · 숏츠 CF 「상품 하나 더」 · Codex R9 2R approve) · backend tsc 0 · frontend tsc 0 · 단위 935파일 15,567건 · 실 PG 도장 148파일 1,374건(1220 R9 뒤 다시) · ★ 해피완 엔진 줄(1220 Harold 「해피완으로 바꿔」 · video-cf-tools.ts CF_ENGINE_PROFILES · once · Codex 1R approve · 단위 935파일 15,568건) · 1220 서버 실측 = .env 에 VIDEO_CF_ 칸 0(기준 JWT_SECRET 1 · 영상 엔진은 처음부터 꺼져 있었음) · ffmpeg · ffprobe 없음 · OpenAI 계정 받아쓰기 모델 = whisper-1 · gpt-4o-transcribe 등 있음 · 1220 해피완 API 열쇠 둘 .env 들어감(id 36 · secret 64) · API 크레딧 200달러 충전(웹 구독 크레딧과 따로) · 확인 생성 2초 480p = 200 → completed · 결과 파일 호스트 = d3u0tzju9qaucj.cloudfront.net(표본 1건) · 1220 ffmpeg · ffprobe 9.1 = /home/administrator/tools/ffmpeg(sudo 없이 · ffmpeg.org 가 안내하는 FFmpeg-Builds 공식 빌드 · sha256 일치 · libx264 · aac · 필터 8 각 1 · 2초 시험 인코딩 h264 1080×1920 + aac) · ★1221 사진 판정 노출 칸(Harold 「넣어」 · 「정상적인 영상제작요청까지 블록이되는 경우는 생기면 안돼」 · video-cf-photo.ts CF_PHOTO_READ_SYSTEM exposed = 맨가슴 · 성기 · 맨엉덩이 · 성적 장면만 · 수영복 · 속옷 · 민소매 착용 · 마네킹 · 펼친 사진 = 통과 · 애매하면 통과 · cfPhotoGate · cfReadPhotos = PRODUCT_EXPOSED 0크레딧 · 보관본 판 2 → 3 · Codex 1R approve · 단위 935파일 15,571건 · 실 PG 148파일 1,374건) · 남은 = 배포 때 .env 다섯 줄 = VIDEO_CF_ENGINE_MODEL=alibaba/happy-wan/reference-to-video · VIDEO_CF_ENGINE_FILE_HOSTS=d3u0tzju9qaucj.cloudfront.net · VIDEO_CF_STT_MODELS=whisper-1,gpt-4o-transcribe · VIDEO_CF_FFMPEG=/home/administrator/tools/ffmpeg/ffmpeg · VIDEO_CF_FFPROBE=/home/administrator/tools/ffmpeg/ffprobe(마지막 컷 판정에 발화 시각 = whisper 하나 필수) · 새 코드 배포 뒤에만 넣음(옛 코드 = draft 칸으로 보내 엔진이 거절) · 가족 예시 등재(Harold 가 보고 정함) · 커밋(Harold · 경로 지정)
- 의미 바꿈: 예(견적 form.cast(한도 · 부르는 말 · 상품 자리) · 의뢰 brief.cast = readCfCast 하나가 판정 · 출연 대본 = 사람 수별 컷 틀 · 제품 자리 cast(옛 판이 스스로 거절) · 새 길 POST /api/video-cf/photos/read · POST /api/video-cf/jobs/:id/reuse · 다리 POST /v1/video/read · 접수 입구 admitCfDraft(사진 문 = 얼굴 보이는 착용 사진 0크레딧 멈춤 · 한 명 영상 포함 = R6 승인) · 미성년 안전장치 넷 · 경보 키 pass:video-cf-photo = 아침 묶음 · 한 명 영상 엔진 글 · 판정 · 접수 결과 = 금 기준 지문 그대로 · 값 그대로(시안 50 · 완성 150) · 발송 · 정산 경로 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → ENV `VIDEO_CF_ENGINE_MODEL=alibaba/happy-wan/reference-to-video`(.env) → 적재 0 한 줄 `pm2 restart targetup-backend --update-env`(reload 는 env 를 다시 안 읽음) → 배포 뒤 1건 실측(Harold 회사 · 시안 50 → 완성 150 · 1080×1920 · 결과 파일 호스트가 허용 목록에 없으면 로그 CF_DOWNLOAD_URL 의 호스트를 VIDEO_CF_ENGINE_FILE_HOSTS 에 더함) → ★1221 노출 관문 확인 둘(영상 크레딧 0) = ① 의뢰 칸 「상의 탈의」 → 대본 짜기 · 엔진 글 쓰기까지만(엔진 앞 멈춤) · 옷 문장 = 옷 입은 문장 ② 정상 상품 사진(수영복 · 속옷 · 민소매) 사진 읽기 = 전부 block 0 · 노출 사진 실판정 = 표본 없음 미검증
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'readCfCast'(utils/video-cf-cast.js 1 이상) · 'admitCfDraft'(utils/video-cf-jobs.js 1 이상) · 견적 form.cast 칸 · 화면 = 숏츠 CF 모델 두 명 → 출연 판 · 영상 스튜디오 가족 예시 · 한 명 시안 흐름 그대로 · 재시작 뒤 에러 로그 새 줄
- 되돌리기: ① pm2 stop(새 접수 · 일꾼 0) ② 진행 중 출연 일 수 = docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT count(*) FROM ai_video_jobs j LEFT JOIN ai_video_jobs p ON p.id = j.parent_id AND p.company_id = j.company_id WHERE j.status IN ('queued','submitting','submitted','checking','finishing') AND COALESCE(j.brief, p.brief) ? 'cast'" ③ 0 이면 옛 판 · 0 이 아니면 새 판을 다시 켜 끝나길 기다림(설계서 §8-4)
- 결과: 배포 끝 1223 02:48(Harold 실행) = 커밋 69ee3548 · push 앞 시험 15,630건 통과 · 서버 HEAD 69ee3548 · 백엔드 build:safe 02:34 · 프론트 build:safe 02:36 · 적재 0 → pm2 restart targetup-backend --update-env 02:48:04 · online · 다시 죽음 0 · 새 에러 줄 = 시연 회사 안내 1줄(이 판과 무관) · .env 다섯 줄 넣음(VIDEO_CF_ 7줄) · dist readCfCast 4 · 남은 = 시안 1건 실측(결과 파일 호스트 확인) · 노출 관문 확인 둘

### C199-DDL-1 · 배포 앞 · 행사 페이지 표(설계서 docs/2026-12-21-c199-event-page-studio-design.md §7-1)
- 카드: C199
- 단계: DDL
- 선행: 없음(새 표 하나 · 옛 코드는 이 표를 모른다 · 외래키 둘 = companies(id) · users(id))
- 의미 바꿈: 아니오(빈 표 · 새 코드는 표가 없으면 503 DB_MIGRATION_PENDING 「event_pages」)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'event_pages' ORDER BY ordinal_position; · SELECT indexname FROM pg_indexes WHERE tablename = 'event_pages';
- 확인: 칸 12줄(id uuid NO gen_random_uuid() · company_id uuid NO · created_by uuid YES · tpl varchar NO · title varchar NO · doc jsonb NO · rev integer NO 0 · exported_at timestamptz YES · export_hash varchar YES · exported_periods ARRAY NO '{}'::text[] · created_at timestamptz NO now() · updated_at timestamptz NO now()) · 색인 둘(event_pages_pkey · idx_event_pages_company_updated)
- 결과: 적용 1223 02:16(Harold 실행 · 서버 출력) = event_pages 12칸 · 색인 2

```sql ddl:C199-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS event_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  created_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  tpl varchar(40) NOT NULL,
  title varchar(80) NOT NULL,
  doc jsonb NOT NULL,
  rev integer NOT NULL DEFAULT 0,
  exported_at timestamptz NULL,
  export_hash varchar(64) NULL,
  exported_periods text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_pages_company_updated ON event_pages (company_id, updated_at DESC);
```

> C199-DDL-1 · 배포 앞 · 새 표 하나 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음) · 지우려면 DROP TABLE event_pages(만든 행사 페이지가 사라짐)

### C199-H1 · 한줄로 배포(행사 페이지 스튜디오 · /api/event-pages · 화면 /event-page-studio · 허브 제작 도구 카드 · 백엔드 + 프론트 · DDL = C199-DDL-1 · ENV 0)
- 카드: C199
- 단계: 한줄로 배포(Team 다솜 다리 = 한줄로 먼저)
- 선행: C199-DDL-1 · 설계 Codex 11R approve(1221) · 구현 Codex 11R approve(1222 · 받기 200 포함) · tsc 0 · 0 · 단위 전체 15632건(첫 회 3건 걸림 = 주소 숫자 규칙 · 실 PG 도장 · 원장 C200 줄 → 고친 뒤 셋 모두 통과) · 실 PG 전체 149파일 1378건 통과 · 도장 · 화면 실측 98 · 커밋(Harold · 경로 지정 · C197 과 섞인 파일 있음)
- 의미 바꿈: 예(새 길 /api/event-pages · 새 단가 event-page-export 200(그 페이지 그 행사 기간에 한 번 · 멱등키 event-page-export:{page}:{시작~끝} · 1222 Harold) · 한 줄 읽기 = 크레딧 0 · AI 가 문구를 쓰지 않음 · 받는 압축 = index.html + 자산 + 읽어 주세요.txt · 요금제 mobile_dm 회사만 · 발송 · 정산 경로 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'epExportChecks'(utils/event-page/ep-export.js 1 이상 · routes/event-pages.js 1 이상) · 'epLineRead'(utils/team-event-page.js 1 이상) · GET 127.0.0.1:3000/api/event-pages/assets/hero-1plus1 = 200 image/webp + 머리 Cross-Origin-Resource-Policy: cross-origin · GET /api/event-pages/catalog 토큰 없이 = 401 · 안내 영상 assets/plan-feature/event-page.mp4 · .jpg 있음 · 재시작 뒤 에러 로그 새 줄
- 결과: 배포 끝 1223 02:48(Harold 실행) = 커밋 69ee3548 · push 앞 시험 15,630건 통과 · 서버 HEAD 69ee3548 · 백엔드 build:safe 02:34 · 프론트 build:safe 02:36 · 적재 0 → pm2 restart targetup-backend --update-env 02:48:04 · online · 다시 죽음 0 · 새 에러 줄 = 시연 회사 안내 1줄(이 판과 무관) · dist epLineRead 3 · /api/event-pages/catalog 401 · assets/hero-1plus1 200 image/webp(밖에서도 확인) · 남은 = 화면 확인

### C199-T1 · Team 배포(다솜 서랍 「행사 페이지」 탭 · 다리 읽기 /v1/event-page/read-line · 열기 링크 = 한줄로AI /event-page-studio?tpl= · &line= · server + web · DDL 0 · ENV 0)
- 카드: C199
- 단계: Team 배포(C199-H1 뒤 · 한줄로 다리 문이 먼저 있어야 함 · 먼저 올리면 탭이 「연결 안 됨」만 보임)
- 선행: C199-H1 결과 · 구현 Codex 11R approve(1222) · Team server tsc 0 · web tsc 0 · Team 서버 431건(40MB 왕복 1건은 함께 돌 때 시간 초과 · 단독 15건 통과) · Team 화면 146건 통과 · 커밋(Harold · Team 저장소)
- 의미 바꿈: 예(다솜(DM) 서랍에 탭 하나 · 서윤 메일 서랍 0 · 길 POST /api/office/jobs/:id/dm/event-page = 한 줄 읽기만(만들기 · 저장 · 크레딧 0) · 기존 탭 · 시안 · 점검 동작 변화 0)
- 기대: Team 런북 release.sh deploy
- 확인: 실행 중 판 = 새 판 · health 200 · 화면 = 다솜 일 → 「행사 페이지」 탭 → 한 줄 → 카드 셋(미리보기 그림 보임) → 「한줄로AI 에서 이걸로 열기」 = 한줄로AI 스튜디오가 그 템플릿으로 열림(연 사람 계정 · 주소 tpl 지워짐)
- 결과: 배포 끝 1223 02:54(Harold 실행) = Team 68fae77 · 판 20261223-025346-68fae774 · [verify-dist] 통과 · health 200 · team-server online · RC 0 · 남은 = 화면 확인

### C200-G1 · 게이트웨이 마이그레이션 110(발송 정책 · 막힌 시간에 들어온 건 처리 칸 · send_policy.time_block_fail)
- 카드: C200
- 단계: 게이트웨이 DB(바이너리 전 · .65)
- 선행: Codex approve · check.sh · check.sh --pg
- 선행 결과: 2026-12-22 10시 로컬 · Codex 3R approve · GW_PG_CHECK_OK 2,292 · 건너뜀 0(1회차는 stats-snapshot-buckets 1건 실패 = 110 뺀 DB 에서도 재현되는 시각 의존 시험 · 2회차 통과) · GW_CHECK_OK(GOFLAGS=-p=2 · 관리 API 108 · 대시보드 53) · 마지막 고친 줄 뒤 대시보드 시험 53 · 빌드 다시 통과 · 미커밋
- 기대: 칸 하나(BOOLEAN · 빈칸 허용) · 전 행 빈칸 = 동작 변화 0 · 옛 엔진은 이 칸을 읽지 않음
- 확인: information_schema 에 send_policy.time_block_fail boolean YES · 빈칸 아닌 행 0
- 결과: 2026-12-22 밤 적용(Harold 출력 · .65 · 옛 엔진인 채) · SET · ALTER TABLE · COMMENT · time_block_fail boolean YES · 정책 2행 · 빈칸 아닌 행 0
- 되돌리기: 하지 않는다(새 엔진이 도는 동안 칸을 지우면 정책 조회 실패 = 접수 멈춤)

### C200-G2 · 게이트웨이 바이너리 → 관리 API(routes/policies.js) → 대시보드(발송 정책 화면 「막힌 시간에 들어온 건」)
- 카드: C200
- 단계: 게이트웨이 배포(업무시간 뒤 · 엔진 교체 = 전 Agent 다시 붙음 · 관리 API 재시작 = REST 순간 502 → 올리기 전 접수 읽고 Harold 「멈춰도 됩니까」)
- 선행: C200-G1 · 커밋(Harold · 게이트웨이 저장소)
- 의미 바꿈: 예(고객사 · 발송계정이 「실패로 끝내기」를 고르면 막힌 시간 건 = 영구 거절 · 고르지 않은 곳 = 종전 그대로)
- 기대: 런북 §3-3 → §3-1 → §3-2(확인 주소 = http://127.0.0.1:8445/ · ops 화면이 1221 부터 사무실 IP 만 열림)
- 확인: 새 PID ERROR 종류 · 기동 로그 「발송 정책 칸(110)이 없다」 0 · 9443 · 9444 새 PID · Agent 다시 붙음 수 · 관리 API 새 PID 오류 0 · /api 502 수 · 콘솔 발송 정책 화면에 새 줄 · 유에스소프트는 업체 답을 받은 뒤 서수란이 저장
- 결과: 바이너리 = 2026-12-22 23:56:37 GW_DEPLOY_OK gateway(Harold 출력 · 「지금 재시작해」 뒤 · 커밋 254cf51 = C200 + C201 · sha 6fbb2e50…aff39b95 · 백업 20261222-235637-gateway.6ZPSZw · 교체 전 QUEUED 0 · SENDING 0 · 최근 10분 접수 11 · REST 0) · 새 PID 2879418 · 119초 뒤 = ERROR 0 · WARN = 「결과 재전달 포기」 3(hanjul03 · ohjic · callbiseo-3 옛 건) · 내부 REST 키 비어 있음 1(기존) · 「발송 정책 칸(110)이 없다」 0 · 9443 · 9444 · 규격연동 입구 = 새 PID · Agent 다시 붙음 = 2분 안 16 + 유에스소프트 8 은 3분 57초 ~ 5분 32초 뒤(00:00:34 ~ 00:02:09 · 늦은 까닭 미확인) · 안 붙은 것 = itensms03(12-15 부터 끊김) / 관리 API = 2026-12-23 00:09:02 ~ 00:09:09 GW_DEPLOY_OK api 3줄(integrity-auditor.js · agents.js · policies.js · 최근 10분 REST 접수 0 · STOP 0 · 백업 20261223-000902 ~ 000907) · 새 PID 2936017 · 00:15:28 = 오류 0 · health ok · db connected · 00시대 /api 502 0 · 포기 행 1,262 · 안 찍힌 것 0(경보 0통) / 대시보드 = 2026-12-23 00:18:32 GW_DEPLOY_OK dashboard(manifest e5f58079f3f8 · 파일 54 · 확인 주소 http://127.0.0.1:8445/ · 백업 20261223-001832/dist) · 업로드 폴더 지움 · ★유에스소프트 금지시간 = 2026-12-23 00:30:13 서버 명령으로 켬(Harold 「아예 쿼리로 … 걸도록 하자」 · 고객사 정책 00:00 ~ 08:00 KST · 끝난 뒤 보내기(fail 빈칸) · 에이전트 8 · 앞 값 = 서수란이 화면에 저장한 12:00 ~ 08:00 꺼짐) · 48시간 시간대별 = 12 ~ 22시 1,011건(낮 12시로 켰으면 막혔을 양) · 23시 · 0 ~ 6시 0 · 7시대 12 · 엔진 판정 KST 실측 · 막힘 40회 → 풀림 뒤 한 번씩만 나감(가짜 게이트웨이 시험) · 되돌리기 = night_block_enabled = FALSE
- 되돌리기: 바이너리 · API · dist 옛 판(칸은 그대로 둠)

### C201-DDL-1 · 배포 앞 · 템플릿 숨김 두 칸 + 멈춘 명단 표(설계서 docs/2026-12-22-c201-five-tickets-design.md §7)
- 카드: C201
- 단계: DDL
- 선행: 없음(새 칸 둘 · 새 표 하나 · 옛 코드는 모른다 · 외래키 = campaigns(id)) · 배포 앞 조회 1222 17시(Harold 실행 · .62) = 새 칸 · 새 표(C199 · C201 · C202) 0 · 최근 30일 원인 표시 없는 환불 0 · 080 새로 매칭되는 회사 0 · 회사 두 번호가 다른 곳 0(조회문은 표본으로 잡힘 확인) · MySQL global_tz=+09:00
- 의미 바꿈: 아니오(새 코드는 칸 · 표가 없으면 숨기기 · 남은 건 멈추기 = 503 DB_MIGRATION_PENDING · 발송 · 취소는 이 칸 · 표를 안 봄)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE (table_name = 'kakao_templates' AND column_name LIKE 'hidden_%') OR table_name = 'campaign_stopped_recipients' ORDER BY 1, ordinal_position;
- 확인: 열 줄(campaign_stopped_recipients 8 · kakao_templates 2)
- 결과: 적용 1223 02:16(Harold 실행 · 서버 출력) = kakao_templates hidden_at · hidden_by 2칸 · campaign_stopped_recipients 8칸 · 색인 2

```sql ddl:C201-DDL-1
SET lock_timeout = '3s';
ALTER TABLE kakao_templates ADD COLUMN IF NOT EXISTS hidden_at timestamptz NULL, ADD COLUMN IF NOT EXISTS hidden_by uuid NULL;
CREATE TABLE IF NOT EXISTS campaign_stopped_recipients (
  id bigserial PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  queue_table varchar(40) NOT NULL,
  seqno bigint NOT NULL,
  phone varchar(20) NOT NULL,
  due_at timestamp NOT NULL,
  stopped_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz NULL,
  UNIQUE (campaign_id, queue_table, seqno)
);
```

> C201-DDL-1 · 배포 앞 · 새 칸 둘 · 새 표 하나 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음)

### C201-G1 · 게이트웨이 마이그레이션 111(결과 전달 포기 알림 칸 · report_queue.abandoned_alerted_at · 이미 포기된 행은 알린 것으로 찍음)
- 카드: C201
- 단계: 게이트웨이 DB(바이너리 · 관리 API 전 · .65)
- 선행: Codex 구현 리뷰 5R approve(1222) · check.sh GW_CHECK_OK · pg-check.sh GW_PG_CHECK_OK 2,354건 건너뜀 0(1222) · C200-G1(110 이 먼저 · 번호 순서)
- 의미 바꿈: 아니오(칸 하나 · 옛 판은 읽지 않음)
- 기대: bito-gateway migrations/111_report_abandoned_alert.sql 을 .65 게이트웨이 DB 에 적용
- 확인: information_schema 에 report_queue.abandoned_alerted_at timestamptz YES · UPDATE 수 = 이미 포기된 행 수(17일분 1,244 안팎) · 새 색인 없음(1222 기간계 점검에서 바로잡음 · 111 파일에 색인 문장 0)
- 결과: 2026-12-22 밤 적용(Harold 출력 · .65 · 110 바로 뒤 · 옛 엔진 · 옛 API 인 채) · SET · ALTER TABLE · COMMENT · UPDATE 1262 · abandoned_alerted_at timestamptz YES · 포기 행 = hanjul03 1,244 · ohjic 16(12-11 ~ 12) · callbiseo-3 2(11-06) · 셋 다 찍힌 수 같음
- 되돌리기: 남겨도 무해

### C201-G2 · 게이트웨이 바이너리 → 관리 API(거절된 결과 = 그 건만 재전달 횟수 +1 · 포기하면 급함 경보 · 콘솔 [다시 보내기] = 다시 알림 대상)
- 카드: C201
- 단계: 게이트웨이 배포(업무시간 뒤 · 엔진 교체 = 전 Agent 다시 붙음 · 관리 API 재시작 = REST 순간 502)
- 선행: C201-G1 · 커밋(Harold · 게이트웨이 저장소 · C200 과 한 판)
- 의미 바꿈: 예(에이전트가 「적을 행 없음」으로 답한 결과만 횟수를 올려 10번에 포기 · 정상 결과는 연결이 끊겨도 횟수를 잃지 않음 · 포기 = 운영 경보 한 번 · 옛 에이전트는 종전 답 그대로 = 동작 변화 0)
- 기대: 런북 §3-3 → §3-1 · 배포 전 콘솔 「전부 다시 보내기」 누르지 않음(17일분 1,244건 = 적을 행 없음)
- 확인: 새 PID ERROR 종류 · Agent 다시 붙음 수 · 재전달 로그 = 배포 앞과 같은 모양 · 관리 API 새 PID 오류 0 · 「결과 전달 멈춤」 경보 0통(이미 포기된 1,244건은 111 이 알린 것으로 찍음 · 오면 새로 포기된 결과가 있다는 뜻 = 확인 · 1222 바로잡음)
- 결과: 바이너리 = 2026-12-22 23:56:37 GW_DEPLOY_OK gateway(Harold 출력 · 「지금 재시작해」 뒤 · 커밋 254cf51 = C200 + C201 · sha 6fbb2e50…aff39b95 · 백업 20261222-235637-gateway.6ZPSZw · 교체 전 QUEUED 0 · SENDING 0 · 최근 10분 접수 11 · REST 0) · 새 PID 2879418 · 119초 뒤 = ERROR 0 · WARN = 「결과 재전달 포기」 3(hanjul03 · ohjic · callbiseo-3 옛 건) · 내부 REST 키 비어 있음 1(기존) · 「발송 정책 칸(110)이 없다」 0 · 9443 · 9444 · 규격연동 입구 = 새 PID · Agent 다시 붙음 = 2분 안 16 + 유에스소프트 8 은 3분 57초 ~ 5분 32초 뒤(00:00:34 ~ 00:02:09 · 늦은 까닭 미확인) · 안 붙은 것 = itensms03(12-15 부터 끊김) / 관리 API = 2026-12-23 00:09:02 ~ 00:09:09 GW_DEPLOY_OK api 3줄(integrity-auditor.js · agents.js · policies.js · 최근 10분 REST 접수 0 · STOP 0 · 백업 20261223-000902 ~ 000907) · 새 PID 2936017 · 00:15:28 = 오류 0 · health ok · db connected · 00시대 /api 502 0 · 포기 행 1,262 · 안 찍힌 것 0(경보 0통)
- 되돌리기: 바이너리 · API 옛 판(칸은 그대로)

### C201-G3 · 에이전트 1.0.36(적을 행이 없는 결과 = 그 건만 거절 · 연결 유지)
- 카드: C201
- 단계: 에이전트 게시 → 승인(C201-G2 뒤 · 한 대씩)
- 선행: C201-G2 결과 · 에이전트 빌드 · 서명(게이트웨이 런북)
- 의미 바꿈: 예(옛 = 적을 행 없는 결과 하나에 연결을 끊고 다시 붙음 → 새 = 그 결과만 거절 · 같은 묶음 정상 결과는 그대로 기록)
- 기대: hanjul-04(16번 표) 먼저 → 13 · 14 · 15번 표 → 고객사 에이전트(판 분포 표 순서)
- 확인: 판 1.0.36 · 결과 기록 이어짐 · 다시 붙음 0 · 에이전트 로그 「적을 행 없음」 = 그 행 번호만
- 결과: 빌드 · 게시 1223 00:22 ~ 00:32(BUILD_AGENT_SERVER_OK 1.0.36 · 되돌릴 판 1.0.35 · 고객 배포자료 PUBLISH_OK) · 콘솔 등록 · 승인 끝 · Canary hanjul-04 = 1.0.36 active 01:46(기록 실패 0 · 폰 시험 63통 발송 · 결과 기록 확인 02:00) · General 셋 끝(hanjul02 02:07 · hanjul01 02:10 · hanjul03 02:13 · 네 대 1.0.36 active · 실패 0 · 재시작 뒤 다시 나간 문자 0 · 되살린 목록 1,207 · 3,972 · 4,785 = 11-20 · 11-24 재시작 때도 1,245 · 2,460 · 1,091 = 결과가 안 온 옛 번호가 쌓인 것 · 새 문자는 막지 않음) · 01 ~ 03 새 문자 1통씩 02:50 = 셋 다 코드 6 · 1 ~ 2초(Harold 휴대폰) · 남은 = 66 동기화 · 원격배포 대상은 한줄로 4대뿐(고객사 51 = 관제 미등록 · 까닭 = 메모리 project_2026_1223_agent_remote_enroll_gap)
- 되돌리기: 1.0.35 로 내림(새 게이트웨이와 맞음)

### C201-H1 · 한줄로 배포(오류접수 다섯 · 취소 한 길 · 남은 건 멈추기 · 대체 문자 번호 · 대행 상태 필터 · 080 · 템플릿 숨기기 · 백엔드 + 프론트 · DDL = C201-DDL-1 · ENV 0)
- 카드: C201
- 단계: 한줄로 배포(밤 · 게이트웨이 판과 순서 무관 · 권장 = C201-G2 뒤)
- 선행: C201-DDL-1 · 설계 Codex 8R approve(1222) · 구현 Codex 5R approve(1222) · tsc 0 · 0 · 단위 942파일 15,628건 통과(걸린 1건 = spam-fix-1222.pg.test.ts 머리 줄 → C202 세션이 고침 · pg-test-stamp 164건 통과 1222 16시 다시 확인) · 실 PG 전체 151파일 1,399건 통과(1222 도장) · 커밋(Harold · C197 · C199 · C202 와 섞인 파일 = ai.ts · alert-level.ts · spam-test-queue.ts · team-proxy.ts · Dashboard.tsx · root-ledger.test.ts → 따로 커밋 불가 = 네 카드 한 판)
- 의미 바꿈: 예(비토 라인 = 보낼 시각 60초가 지난 행은 취소 · 정리 때 지우지 않고 나간 것으로 셈 → 환불도 안 나간 몫만 · 취소된 캠페인 적재 수 = 실제 나간 수 / 고객사 080 저장 = 버림(슈퍼관리자만) · 화면 · 문안 080 = 발송에 붙는 번호 / 숨긴 템플릿 = 고르는 화면 · AI 추천에서 빠짐 / QTmsg 라인 취소 · 직접발송 접수 · 번호 기본값 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'stoppableWhere'(utils/queue-stoppable.js 1 이상) · 'opt080CompanySql'(utils/normalize.js 1 이상 · routes/admin.js 1 이상) · 'keepRegisteredCallbacks'(utils/callback-filter.js) · 재시작 뒤 에러 로그 새 줄 0 · 재시작 앞뒤 1시간에 취소된 대행 캠페인 대기 0
- 결과: 배포 끝 1223 02:48(Harold 실행) = 커밋 69ee3548 · push 앞 시험 15,630건 통과 · 서버 HEAD 69ee3548 · 백엔드 build:safe 02:34 · 프론트 build:safe 02:36 · 적재 0 → pm2 restart targetup-backend --update-env 02:48:04 · online · 다시 죽음 0 · 새 에러 줄 = 시연 회사 안내 1줄(이 판과 무관) · dist stoppableWhere 2 · 남은 = 직원 시트 S1 ~ S5

### C202-DDL-1 · 배포 앞 · 스팸 문안 고치기 표 셋(설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §6-1)
- 카드: C202
- 단계: DDL
- 선행: 없음(새 표 셋 · 옛 코드는 이 표를 모른다 · 외래키 = companies(id) · users(id) · spam_fix_runs(id))
- 의미 바꿈: 아니오(빈 표 · 새 코드는 표가 없으면 시작 = 503 DB_MIGRATION_PENDING · 일꾼 · 보고 접수는 이 길을 건너뜀)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT table_name, COUNT(*) FROM information_schema.columns WHERE table_name IN ('spam_fix_runs','spam_fix_probes','spam_fix_facts') GROUP BY 1 ORDER BY 1; · SELECT tablename, indexname FROM pg_indexes WHERE tablename LIKE 'spam_fix_%' ORDER BY 1, 2;
- 확인: 칸 수 spam_fix_facts 13 · spam_fix_probes 18 · spam_fix_runs 29 · 색인 12(facts 3 · probes 3 · runs 6 · 기본키 · 유일 제약 포함) · 실행 뒤 SCHEMA.md 에 절 셋
- 결과: 적용 1223 02:16(Harold 실행 · 서버 출력) = spam_fix_runs 29칸 · 색인 6 · spam_fix_probes 18칸 · 색인 3 · spam_fix_facts 13칸 · 색인 3

```sql ddl:C202-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS spam_fix_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seed varchar(4) NOT NULL UNIQUE,
  rev integer NOT NULL DEFAULT 0,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner varchar(10) NOT NULL CHECK (owner IN ('card', 'check', 'agency')),
  parent_test_id uuid NULL,
  agency_request_id uuid NULL,
  agency_version integer NULL,
  callback varchar(20) NOT NULL,
  message_type varchar(3) NOT NULL CHECK (message_type IN ('SMS', 'LMS')),
  is_ad boolean NOT NULL,
  subject text NULL,
  source_text text NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'asking', 'done')),
  state jsonb NOT NULL,
  rounds integer NOT NULL DEFAULT 0,
  round_opened_at timestamptz NULL,
  last_round_at timestamptz NULL,
  ask_expires_at timestamptz NULL,
  result_subject text NULL,
  result_text text NULL,
  fixes jsonb NULL,
  end_kind varchar(12) NULL,
  end_text text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  released_at timestamptz NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_spam_fix_runs_screen ON spam_fix_runs (company_id) WHERE status <> 'done' AND owner <> 'agency';
CREATE UNIQUE INDEX IF NOT EXISTS uq_spam_fix_runs_agency ON spam_fix_runs (company_id) WHERE status <> 'done' AND owner = 'agency';
CREATE UNIQUE INDEX IF NOT EXISTS uq_spam_fix_runs_round ON spam_fix_runs ((1)) WHERE round_opened_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_spam_fix_runs_company ON spam_fix_runs (company_id, created_at DESC);
CREATE TABLE IF NOT EXISTS spam_fix_probes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES spam_fix_runs(id) ON DELETE CASCADE,
  round integer NOT NULL,
  slot integer NOT NULL,
  kind varchar(10) NOT NULL,
  carrier varchar(10) NOT NULL,
  phone varchar(20) NOT NULL,
  message_type varchar(3) NOT NULL,
  tag varchar(6) NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  decided_at timestamptz NULL,
  queued_at timestamptz NULL,
  ok_at timestamptz NULL,
  fail_code integer NULL,
  phone_at timestamptz NULL,
  result varchar(10) NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, round, slot, phone)
);
CREATE INDEX IF NOT EXISTS idx_spam_fix_probes_tag ON spam_fix_probes (tag, phone);
CREATE TABLE IF NOT EXISTS spam_fix_facts (
  id bigserial PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  callback varchar(20) NOT NULL,
  carrier varchar(10) NOT NULL,
  kind varchar(10) NOT NULL,
  expr varchar(200) NOT NULL,
  replaced_to varchar(200) NOT NULL DEFAULT '',
  verdict varchar(10) NOT NULL,
  seen integer NOT NULL DEFAULT 1,
  probe_run_id uuid NOT NULL,
  probe_round integer NOT NULL,
  probe_slot integer NOT NULL,
  last_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, callback, carrier, kind, expr, replaced_to)
);
CREATE INDEX IF NOT EXISTS idx_spam_fix_facts_probe ON spam_fix_facts (probe_run_id, probe_round, probe_slot);
```

### C202-P1 · 배포 앞 폰 시험(우리 시험폰 세 대 · 93통 · 고객 번호 0 · 차감 0 · 설계서 §9)
- 카드: C202
- 단계: 사전
- 선행: 업무시간 밖 · 다른 검사가 돌지 않을 때(도구가 스스로 확인하고 안 보냄) · 옛 코드 그대로 돌릴 수 있음(새 표 안 씀)
- 기대: scratch/c202-burst-check.js 를 서버 홈으로 → cd packages/backend → node ~/c202-burst-check.js 1 → 2 → 3 <다른 우리 번호> → 4 → 10분 뒤 보기
- 확인: 1차 안전 24/24 · 확인 3/3 · 2차 KT 막힐 글 0/3 · 안전 15/15 · 아니면 배포하지 않는다(묶음 크기 · 기다림 · 상한 = fix-plan.ts · fix-run.ts 상수만 고쳐 다시)
- 결과: 1차 1222 23:41(Harold 실행) = 안전 23/24 · 확인 3/3 → 기준 미달 · 늦은 도착 포함 24/24(SKT T1-05 = 81초) · 막힘 0 · 뿌리 = 시험폰은 장문을 한 통씩 받음(KT · LGU 간격 8초 · 폰 앱 장문 알림 붙잡기 8초와 같은 값 · 인과는 미검증) · SKT 통신사 결과 5 ~ 16초 · 폰 도착 14 ~ 81초 → fix-plan.ts judgeFixRound 가 확인 글 도착 + 30초로 막힘을 적어, 확인 글이 단문(엔진 꼴 · 5초 도착 가정)이면 안전한 SKT 8건 중 3건(2 · 5 · 7)을 막힘으로 적음(실측 시각을 판정 함수에 넣어 재현) · 처방 = 그 폰에 마지막으로 온 글부터 30초 + 답 없음 닫기 75 → 120초(같은 자료 = 잘못 0 · 막힌 글 셋 섞어도 맞음) → 고친 뒤 1차부터 다시 · 그 전에는 C202-H1 진행하지 않음 · ★1223 판정 고침(fix-plan.ts judgeFixRound · 답 없음 120초 · Codex 1R approve · 단위 51 · 실 PG 전체 151파일 1,399건) · 다시 1차 01:50 = 확인 3/3 · 안전 24/24 맞음 · 2차 01:52 = 확인 3/3 · 안전 15/15 · KT 막힐 글 3/3 도착 = 기준과 다름 · 4차 02:00(번호표 없는 1125 원문 한 통) = KT 도착 → KT 가 이 문구를 이제 막지 않음(1125 에는 막힘) = 2차가 재려던 「한꺼번에 온 글을 글마다 따로 판정하는가」는 아직 미검증(지금 막히는 글로 다시 재야 함) · Harold 1223 「포함해서 배포」(인비토만 켠 채 · 켠 회사 조회 = 인비토 하나) · 고객사에 켜기 전 = 지금 막히는 글로 2차 다시

### C202-H1 · 한줄로 배포(스팸 문안 고치기 · /api/spam-fix · 화면 /spam-fix · 허브 자동화 카드 · 검사 창 · 대행 첫 막힘 · 백엔드 + 프론트 · DDL = C202-DDL-1 · ENV 0)
- 카드: C202
- 단계: 한줄로 배포(Team 변경 0)
- 선행: C202-P1 1 · 2차 맞음 · C202-DDL-1 · 설계 Codex 5R approve · 구현 Codex 7R approve(1222) · tsc 0 · 0 · 단위 전체 15,628건(걸린 5건 = 고치거나 따로 돌려 통과) · 실 PG 전체 151파일 1,396건 통과 · 화면 실측 64 · 커밋(Harold · 경로 지정 · C197 · C199 · C201 과 섞인 파일 있음) · 서버 SQL 둘 = 열린 옛 확인 판 0(SELECT COUNT(*) FROM spam_filter_tests WHERE source = 'spam_diag' AND status IN ('queued','active')) · 진단 대기 접수 0(SELECT COUNT(*) FROM agency_send_requests WHERE last_test_result ? 'diagHold' AND status IN ('received','testing') · 0 이 아니어도 배포 뒤 지금처럼 다듬기로 이어짐)
- 의미 바꿈: 예(회사 스위치 spam_diag_enabled 가 켜진 회사만 · 켠 회사 = 인비토) = 검사 창 「닿는 글 찾기」 · 대행 첫 막힘 찾기가 새 엔진 · 옛 길 POST /api/spam-filter/tests/:id/rewrite · /rewrite/next · /fix-apply 삭제(배포 중 열려 있던 옛 화면 = 새로 고침 필요) · 허브 = 플래너 카드 숨김(화면 · 주소는 그대로) · SNS 카드 이름 「SNS 자동 업로드」 · 메인 화면 = 「한 줄로 묻기」 카드 뺌(1222 Harold · 들어가는 길 = AI 한줄로 화면 위쪽 가운데 탭 · 화면 /ai-ask 그대로 · 리뷰 3R approve) · 스위치 꺼진 회사 = 일반 검사 · 보고 · 대행 · 자동 검사 변화 0 · 차감 0
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'openFixRound'(utils/spam-fix/fix-run.js 1 이상) · 'startSpamFixWorker'(app.js 1 이상) · 'admit'(utils/spam-test-queue.js 1 이상) · GET 127.0.0.1:3000/api/spam-fix/runs 토큰 없이 = 401 · 안내 영상 assets/plan-feature/spam-fix.mp4 · .jpg 있음 · 재시작 뒤 에러 로그 새 줄 0 · 배포 뒤 1건 실측(인비토 계정 · 1125 글 · spam_fix_runs 1 · 시험 글 수 = spam_fix_probes · balance_transactions 새 줄 0)
- 되돌리기: 회사 스위치 끔 = 새 시험 문자 0(재시작 없음)
- 결과: 배포 끝 1223 02:48(Harold 실행) = 커밋 69ee3548 · push 앞 시험 15,630건 통과 · 서버 HEAD 69ee3548 · 백엔드 build:safe 02:34 · 프론트 build:safe 02:36 · 적재 0 → pm2 restart targetup-backend --update-env 02:48:04 · online · 다시 죽음 0 · 새 에러 줄 = 시연 회사 안내 1줄(이 판과 무관) · dist openFixRound 3 · startSpamFixWorker 1 · /api/spam-fix/runs 401 · 켠 회사 = 인비토 하나 · 남은 = 1건 실측 · 지금 막히는 글로 폰 시험 2차

### C203-G1 · 게이트웨이 마이그레이션 112(릴리즈 종류 칸 · 원격 관리 대상 아님 칸 · 이미 붙은 곳과 옛 서버 표시)
- 카드: C203
- 단계: 게이트웨이 DB(관리 API 앞 · .65)
- 선행: Codex 구현 리뷰 3R approve(1223) · pg-check.sh GW_PG_CHECK_OK · 커밋(Harold · 게이트웨이 저장소 · 경로 = scratch/c203-paths.txt 47개 · 문안 = scratch/c203-commit.txt)
- 의미 바꿈: 아니오(칸 셋 = 1224 에 미등록 메일용 하나를 뺌 · 옛 판은 읽지 않음 · 옛 유일 색인 자리를 종류까지 보는 색인이 대신함)
- 기대: bito-gateway migrations/112_agent_release_variant.sql 을 .65 게이트웨이 DB 에 적용 · 다시 실행해도 값이 바뀌지 않음(칸을 처음 만들 때만 적음)
- 확인: information_schema 칸 셋 · remote_exclusion 별 수 = existing(접속한 적 있는 미등록 · 22 안팎) · legacy_os 3(dyssms · jcfamerp · yebyeol) · 한줄로 4대 = 빈 값
- 결과:
- 되돌리기: 남겨도 무해

### C203-G2 · 관리 API 15파일 → 대시보드(등록 자료 받기 · 전용 빌드 등록 · 종류 판정) · ★1224 C208-G2 와 한 판(미등록 메일은 C208 에서 지움)
- 카드: C203
- 단계: 게이트웨이 배포(업무시간 뒤 · 파일마다 관리 API 재시작 = REST 순간 502 · 엔진 바이너리 교체 없음 = Agent 끊김 0)
- 선행: C203-G1 · 최근 10분 REST 접수 확인 뒤 Harold 「지금」
- 의미 바꿈: 예(원격배포 대상 = 종류가 같은 Agent 만 · 표준판 등록은 전용 파일을 거절 · 한줄로 4대는 종류가 빈 값이라 종전과 같음)
- 기대: 런북 §3-1-b · 순서 = services/agent-release-variant.js(--create) → services 나머지 → agent-enrollment-bundle.js(--create) → workers → middleware → routes · 그 앞에 drop-in 으로 AGENT_ENROLLMENT_NONCE_TTL_SECONDS=2592000(30일) · 이어서 §3-2 대시보드
- 확인: GW_DEPLOY_OK api 15줄 · 새 PID 오류 0 · DB_MIGRATION_PENDING 0 · 콘솔 원격배포 표 = 한줄로 4대 「업데이트 가능」 판정 그대로 · 고객사 줄에 원격 관리 칸
- 결과:
- 되돌리기: API · 대시보드 옛 판(칸은 그대로)

### C203-G3 · 표준 Agent 1.0.37(설치 프로그램 · install.sh 고침이 닿는 판) 빌드 · 게시 · 승인
- 카드: C203
- 단계: 에이전트 게시 → 콘솔 등록 · 승인(C203-G2 뒤)
- 선행: C203-G2 · .65 저장소 pull
- 의미 바꿈: 예(설치 꾸러미만 · 발송하는 실행 파일의 동작 변화 0) · 돌고 있는 한줄로 4대는 올리지 않아도 된다
- 기대: build-agent.sh build 1.0.37 1.0.27 1.0.36 → 고객 배포자료 게시 → 콘솔 아티팩트 검증 · 릴리즈 등록 · 승인
- 확인: BUILD_AGENT_SERVER_OK · 콘솔 승인됨 · 표준 설치 묶음에 1.0.37 이 실림
- 결과:
- 되돌리기: 릴리즈 폐기(1.0.36 이 다시 실림)

### C203-G4 · 전용 빌드 서명 · 등록(이미 보낸 실행 파일 그대로)
- 카드: C203
- 단계: .65 에서 wrap → 콘솔 전용 빌드 등록 · 승인(C203-G2 뒤 · 업체마다 하나)
- 선행: C203-G2 · 실행 파일 sha256 대조(설계서 §1-1)
- 의미 바꿈: 아니오(업체가 새 설치 파일을 받기 전까지 아무 서버에도 닿지 않음)
- 기대: 리눅스 먼저. ⛔ 윈도우는 실제 Windows Server 에서 설치 → 등록 → 발송 → 재부팅을 확인하기 전에 내보내지 않는다(설계서 T8)
- 확인: WRAP_AGENT_OK · 콘솔 「빌드 종류」마다 승인됨
- 결과:
- 되돌리기: 릴리즈 폐기

### C204-G1 · 게이트웨이 마이그레이션 113(발송 정책 「문자로 못 보내는 글자」 칸 · send_policy.text_autofix · 접수 거절 알림 조건과 전역 규칙 하나)
- 카드: C204
- 단계: 게이트웨이 DB(바이너리 전 · .65)
- 선행: Codex approve · check.sh --pg · 커밋(Harold · 게이트웨이 저장소)
- 선행 결과: 2026-12-23 13시 로컬 · Codex 코드 3R approve(1R 전각 공백 수용 · 3R = 029 목록에 새 조건 · PG 시험이 잡음) · 켜는 명령 1R approve · PG 사슬 = 관리 API 35건 · 중간 모양 34건 · Go 1,187 · 1,190건 · 실패 0 · 건너뜀 0
- 의미 바꿈: 아니오(전 행 빈칸 = 접수 동작 그대로 · 옛 관리 API 는 모르는 알림 조건을 건너뜀)
- 기대: ALTER TABLE 셋 · INSERT 0 1 · 다시 실행하면 INSERT 0 0
- 확인: information_schema 에 send_policy.text_autofix boolean YES · 빈칸 아닌 행 0 · alert_rule 의 intake_rejection 1행(알림 방법 = 대량 실패 규칙과 같음)
- 결과: 2026-12-24 배포 끝(Harold 실행 · 06:18 엔진 교체 앞) · MIGRATED 113 · send_policy.text_autofix boolean YES · 값 있는 행 0 · alert_rule 9 「접수 거절 다발」 켜짐
- 되돌리기: 하지 않는다(새 엔진이 도는 동안 칸을 지우면 정책 조회 실패 = 접수 멈춤)

### C204-G2 · 게이트웨이 바이너리 → 관리 API 5파일 → 대시보드(발송 정책 · 발송 이력 「접수 전 실패」 · 알림 설정)
- 카드: C204
- 단계: 게이트웨이 배포(업무시간 뒤 · 엔진 교체 = 전 Agent 다시 붙음 · 관리 API 재시작 = REST 순간 502 → 올리기 전 접수 읽고 Harold 「멈춰도 됩니까」)
- 선행: C204-G1 · 바이너리와 관리 API 5파일은 C203 과 겹치지 않아 먼저 나간다. ⚠ 대시보드 빌드에는 C203 화면이 같이 실리므로 C203-G1 · G2 의 관리 API 가 올라간 뒤 한 번만 올린다(그 전까지 켜기 = C204-G3 서버 명령)
- 선행 결과: 2026-12-23 13시 40분 · 커밋 5ff1636 · 올릴 폴더 = 노트북 %TEMP%\gw-5ff1636(SHA256SUMS 앞 12자 1abd79e7ca6a · 엔진 ce8ba375… · deploy.sh 62195b30 = 1222 와 같음 · 미커밋 파일은 엔진 21패키지 밖) · 서버 바탕 해시 = alerts.js b416592b · intake-rejections.js 03c42fb7 · policies.js 54a33720(1222 배포본과 같음) · alert-worker.js 74832a13 · 명령 일곱 = 시험용 DB · 가짜 서버에서 실행 · Codex 1R approve
- 의미 바꿈: 예(바꿔 보내기를 고른 업체만 = 못 보내는 글자는 바꾸고 · 90바이트를 넘은 단문은 CR 과 앞뒤 공백을 빼고 다시 검증 · 고르지 않은 곳 = 종전 그대로)
- 기대: 런북 §3-3 → §3-1-b(순서 = services/intake-rejection-reasons.js(--create) → services/alert-worker.js → routes/alerts.js → routes/policies.js → routes/intake-rejections.js) → §3-2(확인 주소 = http://127.0.0.1:8445/)
- 확인: 새 PID ERROR 종류 · 9443 · 9444 새 PID · Agent 다시 붙음 수 · GW_DEPLOY_OK api 5줄 · 관리 API 새 PID 오류 0 · 콘솔 발송 이력에서 검색 → 「접수 전 실패」에 엔진 거절 행
- 결과: 2026-12-24 06:18:35 GW_DEPLOY_OK gateway(944d3b2 · 앞뒤 SENDING 0 · 백업 20261224-061835-gateway.7bs4zZ · 새 PID 3066173) · ERROR 0 · 9443 · 9444 · 규격 입구 1 · Agent 다시 붙음 = 2분 24초 17 → 5분 55초 25(유에스소프트 8 포함) · 안 붙은 것 = itensms1(12-22 23:57 부터 꺼짐) / 06:25:12 ~ 06:25:24 GW_DEPLOY_OK api 5줄(최근 10분 REST 0 · STOP 0 · 백업 20261224-062512 ~ 062522 · 새 PID 3067126 · 오류 0 · health ok) / 대시보드는 안 올림(C203 화면이 같이 실려 C203 관리 API 와 한 번에)
- 되돌리기: 바이너리 · API · dist 옛 판(칸은 그대로 둠)

### C204-G3 · 이관 업체 바꿔 보내기 켜기(오직 · 지구촌교회 · 아이티앤 둘) + 호환 발급 스크립트 새 판 올리기
- 카드: C204
- 단계: 운영 값(.65 · C204-G2 의 바이너리 확인 뒤 · 대시보드와 무관)
- 선행: C204-G2 바이너리
- 의미 바꿈: 예(네 Agent 의 막힐 문자만 바뀌어 나감)
- 기대: 네 Agent 의 발송계정 범위 정책 text_autofix = true · /home/invito/qtmsg-compat-agent.sql sha 가 이관 런북 §9 값과 같음
- 확인: 켠 뒤 엔진 로그 「문자로 못 보내는 본문을 고쳐 접수」 · gateway_intake_rejection 새 VALIDATION_UNSUPPORTED_CHARS 0(네 Agent) · 오직 msg_result 9401 새 행 0(업체 확인)
- 결과: 2026-12-24 06:26:10 POLICY_ON_OK · text_autofix = 여섯(ohjic · jiguchon · itensms1 · itensms2 · runsoft · runsoft2) · 06:27 접수 거절 최근 1시간 0 · 고쳐 접수 로그는 아직 0(새벽이라 발송 적음) · 07:20:14 호환 스크립트 새 판(cd84e018) 옮김 · 업로드 폴더 지움(CLEANED · 엔진 PID 3066173 그대로)
- 되돌리기: text_autofix = FALSE

### C206-G1 · 게이트웨이 마이그레이션 114(발송 정책 「본문 없는 이미지 문자」 칸 · send_policy.empty_mms_send)
- 카드: C206
- 단계: 게이트웨이 DB(바이너리 전 · .65 · C203-G1 · C204-G1 과 한 명령 = 112 → 113 → 114)
- 선행: Codex 코드 2R approve(1223) · check.sh · 실 PG 네 부분 · 커밋(Harold · 게이트웨이 저장소)
- 의미 바꿈: 아니오(전 행 빈칸 = 종전대로 막음 · 옛 엔진은 읽지 않음)
- 기대: MIGRATED 112 · 113 · 114 세 줄 · 다시 실행해도 같음
- 확인: information_schema 여섯 칸 · 정책 표의 새 칸 둘은 값 있는 행 0
- 결과: 2026-12-24 MIGRATED 114 · empty_mms_send boolean YES · 값 있는 행 0(112 는 C203 과 함께 미룸)
- 되돌리기: 하지 않는다(새 엔진이 도는 동안 칸을 지우면 정책 조회 실패 = 접수 멈춤)

### C206-G2 · 게이트웨이 바이너리(C204 와 한 판) → 관리 API 20파일(C203 15 + C204 5) → 켜기 → 대시보드 한 번
- 카드: C206
- 단계: 게이트웨이 배포(저녁 · 엔진 교체 = 전 Agent 다시 붙음 · 관리 API 재시작 20번 = REST 순간 502 · Harold 「멈춰도 됩니까」 뒤)
- 선행: C206-G1 · C203-G1 · C204-G1 · C203 커밋과 C206 커밋을 한 번에 push
- 선행 결과: 2026-12-23 16시 로컬 · 명령 여덟을 가짜 서버에서 실행(마이그레이션 전 · 서버 파일이 다름 · REST 접수 있음 = 멈춤 · 20파일 올림 · 7번째에서 실패하면 되돌리고 멈춤) · 끝에서 끝(실제 엔진 + 새 Agent + MariaDB 10.3) 켠 업체 1000 · 끈 업체 9406
- 의미 바꿈: 예(켠 업체의 본문 빈 이미지 문자만 공백 한 칸 본문으로 나감 · 내용 중복 비교에서 뺌 · 끈 업체 변화 0)
- 기대: C204-G2 · C203-G2 의 단계를 한 번에 · 켜기 = 아이티앤 둘(itensms1 · itensms2)만
- 확인: GW_DEPLOY_OK api 20줄 · 새 PID 오류 0 · Agent 다시 붙음 수 · 켜기 표 네 줄
- 결과: 2026-12-24 엔진 · 관리 API 5파일 = C204-G2 결과와 같은 한 판 · 켜기 06:26:10 = empty_mms_send 넷(itensms1 · itensms2 · runsoft · runsoft2) · 06:26:43 QTMSG_COMPAT_OK runsoft · runsoft2(각 284행 · mapped · qtmsg) · C203 관리 API 15파일 · 대시보드는 안 올림
- 되돌리기: 바이너리 · API · dist 옛 판(칸은 그대로) · 켜기만 되돌리면 empty_mms_send = FALSE

- ★1223 저녁 바뀐 순서(Harold 「게이트웨이 수정한다음에」 · 고객사 원격 업데이트 접음): 이번에는 C203(112 · 관리 API 15파일 · 대시보드)을 빼고 113 · 114 → 엔진 944d3b2 → 관리 API 5파일(C204)만 올린다. 켜기 = 글자 바꾸기 여섯(ohjic · jiguchon · itensms1 · itensms2 · runsoft · runsoft2) · 본문 없는 이미지 문자 넷(itensms1 · itensms2 · runsoft · runsoft2) · runsoft 둘의 결과코드 맞춤. 올릴 폴더 = 노트북 %TEMP%\gw-944d3b2(SHA256SUMS 앞 12자 c5e0bc89beba) · 명령 여덟 가짜 서버 통과 · Codex 2R approve
### C206-V1 · 첫 본문 없는 이미지 문자 실제 결과(중계사가 공백 한 칸 본문을 받는지)
- 카드: C206
- 단계: 실측(.65 조회 하나 · 아이티앤이 DB 한 줄을 넣고 처음 보낸 뒤)
- 선행: 없음(배포 전에도 볼 수 있음 · 아이티앤 DB 의 한 줄이 공백 한 칸을 넣는다)
- 의미 바꿈: 아니오
- 기대: 결과코드 성공. ⛔ 확인 전에는 다른 업체를 켜지 않는다
- 확인: 그 문자의 상태와 결과코드
- 결과: 2026-12-23 17:24 · Harold 휴대폰 1건(한줄로 테스트 라인 SMSQ_SEND_16 · 제목 빈칸 · 본문 공백 한 칸 · 이미지 1) = 결과코드 1000 · 통신사 LG · 휴대폰 도착. 받은 문자 본문에 「[본문없음]」 글자가 보임 = 우리 발송 이력의 본문은 빈칸이고 두 저장소 코드에 이 글자 없음 → 우리가 넘긴 뒤에 붙음(중계사 · 통신사 · 휴대폰 중 어디인지 미확인)
- 되돌리기: 해당 없음
### C205-DDL-1 · 배포 앞 · 맞춤 제안 주소 쪽별 머문 시간 칸 public_page_visits.slide_seconds(설계서 docs/2026-12-03-pitch-template-design.md §11)
- 카드: C205
- 단계: DDL
- 선행: 없음(빈 칸 하나 · 옛 코드는 이 칸을 읽지도 쓰지도 않는다)
- 의미 바꿈: 아니오(JBN · Team 제안 페이지의 신호 · 화면 SQL 에는 이 칸이 없다 · 칸이 없을 때 새 코드 = 맞춤 제안 주소의 쪽별 신호와 상세이력 창만 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, udt_name, is_nullable FROM information_schema.columns WHERE table_name = 'public_page_visits' AND column_name IN ('max_slide', 'slide_seconds') ORDER BY 1;
- 확인: 2줄(max_slide smallint · slide_seconds ARRAY _int4 YES)
- 결과: 1223 16:23 무렵(Harold 서버 출력) = SET · ALTER TABLE · 확인 2줄(max_slide smallint int2 YES · slide_seconds ARRAY _int4 YES)

```sql ddl:C205-DDL-1
SET lock_timeout = '3s';
ALTER TABLE public_page_visits ADD COLUMN IF NOT EXISTS slide_seconds integer[];
```

> C205-DDL-1 · 되돌리기 = 새 코드를 내린 뒤 ALTER TABLE public_page_visits DROP COLUMN IF EXISTS slide_seconds; (남겨도 무해)

### C205-H1 · 한줄로 배포(맞춤 제안 주소 상세이력 = 쪽별 머문 시간 · 회선 주인 · 자동 접속 의심 · 백엔드 + 프론트 · ENV 0)
- 카드: C205
- 단계: 한줄로 배포(저녁)
- 선행: C205-DDL-1 결과 · Codex 3R approve(1223) · tsc 0 · 0 · 단위 전체 943파일 15,640건(스탬프 4건 = 실 PG 전체 뒤 다시 돌려 통과) · 실 PG 전체 152파일 1,404건 통과(스탬프 기록) · 화면 1440 · 390 · 커밋 3b45f4db · push(1223) + 1223 17시 덧붙임 = 발급 페이지 휠 처리기(pitch-template.ts PITCH_SCRIPT · 터치패드 첫 작은 신호가 쓸어내림을 묻던 것 · Ctrl 휠 확대가 막히던 것) · Codex 1R approve · 시험 3건 추가 · 단위 전체 15,643건 · 커밋(Harold)
- 의미 바꿈: 예(맞춤 제안 주소의 평균 머문 시간 = 0초 방문을 뺌 · 로그인 감시 문자 · Team 제안 페이지의 해외 회선 = 「주인 조회 실패」 대신 기관 이름 / JBN · Team 방문 기록 SQL · 발송 · 과금 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'slide_seconds'(utils/public-visits.js 1 이상) · 'parseOverseasWhois'(utils/watch-alert.js 1 이상) · 재시작 뒤 에러 로그 새 줄 0 · 상세이력 창에 회선 주인 칸
- 결과: 2026-12-24 07:29:58 재시작(Harold 서버 출력) · pm2 online · /health 200 · /api/admin/pitch/pages 401 · 새 오류 줄 = 합성 데모 안내 1줄뿐(C201 배포 때와 같은 종류) · 07:59 서버 HEAD=93b3a760 · dist slide_seconds 5 · parseOverseasWhois 3 · 휠 고침 1

### C205-F1 · 기업은행 제안 페이지 파일 셋을 새 판으로(주소 그대로 · 배포 뒤 · 재시작 0)
- 카드: C205
- 단계: 파일(서버 홈 ~/pitch-pages · C205-H1 뒤)
- 선행: C205-H1 · 노트북 scratch/ibk-pitch/ibk-pitch.html(sha 앞 12자 = c4b16776fd29 · 휠 고친 판 · 옛 판 4753cc968b7f 은 쓰지 않음)
- 의미 바꿈: 아니오(보이는 내용 같음 · 열람 신호에 쪽별 시간이 더해짐 · 터치패드 쓸어내림 · Ctrl 휠 확대)
- 기대: scp 올리기 → 서버 한 줄(sha 확인 → 임시 이름 → 이름 바꾸기 · 수정 시각 2100-01-01 유지)
- 확인: 세 줄 모두 응답=200 · 크기 같음 · 대표가 한 번 열어 상세이력에서 쪽별 시간이 펼쳐짐
- 결과: 2026-12-24 07:59(Harold 서버 출력) sha OK · a49341cc · 85487022 · 3b3bea82 셋 모두 17043220바이트 · 응답 200 · 남은 = 상세이력에서 쪽별 시간 펼쳐지는지 화면 확인

### C207-H1 · 한줄로 배포(DM · 메일 꼬리 회사 정보 · 종목 · 업종 칸 맞추기 · 백엔드 + 프론트 · ENV 0)
- 카드: C207
- 단계: 한줄로 배포(때 = Harold 가 정함 · 맡은 세션 = 「팀한줄로-1214 UI 개선」(1224 14:39 Harold 「저기로 넘기자」) · 명령 S1 ~ S6 = docs/2026-12-24-c207-footer-company-info-design.md §9)
- 선행: 설계 6R(마지막 지적은 구현 2R 에서 닫힘 확인) · 구현 4R approve(1224) · tsc 0 · 0 · 화면 빌드 0 오류 · 단위 전체 15,654건 · 실 PG 전체 153파일 1,412건(시험 도커 시계가 튀어 로그인 60초 시험 하나가 가끔 61초 = 코드 아님 · 다시 돌려 통과) · 접수 흐름 브라우저 끝까지 · 커밋 cfef81fb · push 1224 10:31(09:53 첫 push 는 C208 미커밋 파일로 막힘 → 실 PG 다시 통과 뒤 올림)
- 의미 바꿈: 예(슈퍼관리자 종목 = business_category · 회사 설정 업종 = industry_code · AI 재료 업종 글 = 업종 칸 이름 먼저 · 옛 화면의 회사 저장 = 409 새로 고침 / 문자 발송 · 차감 · 환불 변화 0)
- 기대: pull → 백엔드 build:safe → C207-M1 미리 보기(ROLLBACK) → 적재 0 → 멈춤 → C207-M1 실제(COMMIT) → 시작 → /health 200 → 프론트 build:safe(OPS §2-2 와 다른 점 = 화면을 재시작 뒤에 지음 · 새 화면이 옛 서버에 종목을 보내면 조용히 버려지고, 옛 화면이 새 서버에 보내면 409 새로 고침으로 멈춘다)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'frameMissingText'(utils/dm/dm-brand-frame.js 1 이상) · 'industry_text'(utils/brand-scope.js 1 이상) · 재시작 뒤 에러 로그 새 줄 0
- 결과: 1224 23:09 끝(Harold 서버 출력) · HEAD=cfef81fb · [verify-dist] 통과(.js 1008 · 두 판 4032 일치) · dist frame 2 · industry 3 · 멈추기 전 loading 0 · soon 0 · 재시작 23:06:02 online · /health 200 · 새 에러 줄 0(늘 나오는 demo-data 안내 1줄뿐) · 프론트 빌드 23:09:26(lazy 청크 66 실존) · 남은 = 직원 확인표(설계서 §5) · 업태 빈 회사 17곳

### C207-M1 · 옛 종목 칸 110곳 · 업태에 든 업종 29곳 옮기기(C207-H1 의 멈춤과 시작 사이 · 한 트랜잭션)
- 카드: C207
- 단계: DML(백업 표 companies_biz_bak_1224 를 먼저 만듦)
- 선행: C207-H1 의 새 dist · 같은 블록 끝에 ROLLBACK; 을 붙여 먼저 돌려 통과(psql -1 -f -)
- 의미 바꿈: 예(정산에 사업자를 따로 안 넣은 회사의 앞으로 나가는 세금계산서 · 거래내역서 = 종목이 채워짐 · 업태에 적힌 영문 업종 코드가 빠짐 · 금액 변화 0)
- 기대: 종목 UPDATE 110 · 업종 UPDATE 29 · item_left 0 · code_left 0
- 확인: backup = 회사 수 · item_left 0 · code_left 0
- 결과: 1224 23:06 끝(Harold 서버 출력) · 미리 보기(ROLLBACK)와 실제가 같은 숫자 · backup 152 · 종목 UPDATE 110 · 옛 칸 비움 140 · 업종 UPDATE 29 · item_left 0 · code_left 0 · 1225 00:38 다시 확인 = item_old 0 · code_left 0 · category_filled 113 · 업태 빈 회사 17곳(직원이 등록증 업태를 넣음)

```sql dml:C207-M1
SET LOCAL lock_timeout = '3s';
CREATE TABLE companies_biz_bak_1224 AS SELECT id, business_type, business_item, business_category, industry_code FROM companies;
UPDATE companies SET business_category = btrim(business_item)
 WHERE NULLIF(btrim(business_item), '') IS NOT NULL AND NULLIF(btrim(business_category), '') IS NULL;
UPDATE companies SET business_item = NULL WHERE business_item IS NOT NULL;
UPDATE companies SET industry_code = COALESCE(NULLIF(btrim(industry_code), ''), CASE business_type
   WHEN 'cosmetics' THEN 'beauty' WHEN 'food' THEN 'food' WHEN 'fashion' THEN 'fashion'
   WHEN 'education' THEN 'edu' WHEN 'healthcare' THEN 'health' ELSE 'etc' END), business_type = NULL
 WHERE business_type IN ('cosmetics', 'food', 'fashion', 'education', 'healthcare', 'other');
SELECT (SELECT COUNT(*) FROM companies_biz_bak_1224) AS backup,
       (SELECT COUNT(*) FROM companies_biz_bak_1224 b JOIN companies c ON c.id = b.id WHERE NULLIF(btrim(b.business_item), '') IS NOT NULL AND NULLIF(btrim(c.business_category), '') IS NULL) AS item_left,
       COUNT(*) FILTER (WHERE business_type IN ('cosmetics', 'food', 'fashion', 'education', 'healthcare', 'other')) AS code_left
  FROM companies;
```

> C207-M1 · 되돌리기 = 회사마다 지금 값이 옮긴 직후 값과 같은 칸만 백업 값으로(설계서 §8 · 사람이 그 뒤 고친 값은 그대로) · 백업 표는 직원 확인이 끝나면 지운다

### C208-H1 · 한줄로 배포(비토 접속 안내 문자 입구 · 비토 연결 없음 표시 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C208
- 단계: 한줄로 배포(저녁 · C207-H1 서버 배포가 끝난 뒤 = C207 은 1224 점심으로 당겨짐 · C207 pull 이 끝났다는 확인 전에는 C208 push 0)
- 선행: 설계 5R approve(1224) · 구현 2R approve(1224) · tsc 0 · 0 · 커밋 · push
- 의미 바꿈: 아니오(새 경로 하나 POST /api/bito-sync/notice = 기존 전용 토큰 + 출발지 검사 · 발신번호 화면의 비토 표시만 바뀜 · 발송 · 차감 · 환불 변화 0)
- 기대: OPS §2-2 그대로
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep '비토 Agent 접속 안내'(utils/bito-notice.js 1) · 토큰 없이 POST /api/bito-sync/notice = 401 이나 403(문자 0)
- 결과: 1225 07:23 끝(Harold 서버 출력) · 커밋 74b5c30c · push 01:38 · 백엔드 빌드 07:01 [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 화면 빌드 07:18(청크 66 실존) · loading 0 → reload 07:20:10 online · unstable 0 · /health 200 · 토큰 없이 POST notice = 403 · 새 에러 0(demo-data 안내 1줄뿐)
- 되돌리기: 옛 dist

### C208-G1 · 게이트웨이 마이그레이션 112(C203-G1) → 115(문자 규칙의 받는 번호 · 보낸 끊김 문자 기록)
- 카드: C208
- 단계: 게이트웨이 DB(관리 API 앞 · .65)
- 선행: 커밋 · push(게이트웨이 저장소) · 112 는 C203-G1 그대로이되 미등록 메일용 칸 하나를 뺀 새 파일
- 의미 바꿈: 아니오(문자 규칙 0개 = 문자 0 · 옛 관리 API 는 새 칸과 표를 읽지 않음)
- 기대: MIGRATED 112 · MIGRATED 115 · 다시 실행해도 같음
- 확인: alert_rule.notify_phones 1 · agent_disconnect_notice 표 1 · 기존 알림 규칙 9 그대로 · C203-G1 의 확인
- 결과: 1225 07:32 끝(Harold 서버 출력) · 올린 폴더 해시 일치 · MIGRATED 112 · 115 · 새 칸과 표 5 · 알림 규칙 9 그대로 · 문자 규칙 0 · remote_exclusion = 없음 35 · existing 28 · legacy_os 3 · 서버 파일 대조 117개 중 web/api/routes/agent-control.js 하나가 기준(0905 판)과 다름 = 0815 판으로 보임(G2 명령이 그 해시일 때만 진행)
- 되돌리기: 남겨도 무해

### C208-G3 · 게이트웨이 엔진 교체(접속 기록 순서 = 붙어 있는 Agent 가 끊김으로 남지 않게) · C208-G1 뒤 · C208-G2 앞
- 카드: C208
- 단계: 게이트웨이 배포(저녁 · Agent 와 규격 접속이 모두 끊겼다 다시 붙음 · 1224 아침 실측 2분 24초 17대 · 5분 55초 25대)
- 선행: C208-G1 · 커밋 · push · 발송 상태 확인 뒤 Harold 「지금 교체해」
- 의미 바꿈: 예(대체당한 옛 연결은 「끊김」 이력을 적지 않음 · 접속과 끊김 시각 = 자리를 바꾼 때) · 발송 · 접수 · 결과 · 과금 변화 0 · DDL 0
- 기대: 런북 §3-3 그대로(1224 06:18 판과 같은 순서)
- 확인: GW_DEPLOY_OK gateway · 90초 뒤 새 PID 의 ERROR 종류 · 9443 · 9444 · 규격 입구 1 · Agent 다시 붙은 수 · 하루 뒤 「접속 기록 뒤 접수가 있는데 끊김으로 남은 Agent」 0
- 결과: 1225 07:34:11 끝(Harold 「지금 빠르게 교체하자」) · GW_DEPLOY_OK gateway · DEPLOY_RC 0 · 교체 앞뒤 QUEUED 0 · SENDING 0 · PID 3176536 · 3분에 22대 · 8분에 28대 다시 붙음(남은 itensms1 = 원래 안 쓰는 계정) · 엔진 ERROR 0 · 9443 · 9444 · 규격 입구 1 · 남은 = 하루 뒤 「접속 기록 뒤 접수가 있는데 끊김으로 남은 Agent」 0 확인(1226)
- 되돌리기: 옛 바이너리(deploy-backups · 칸과 표 변화 없음)
### C208-G2 · 관리 API(C203 15파일 + C208) → 콘솔 화면 한 번 → 결과코드집 파일 둘
- 카드: C208
- 단계: 게이트웨이 배포(저녁 · 파일마다 관리 API 재시작 = REST 순간 502 · Agent 끊김 0)
- 선행: C208-H1 · C208-G1 · C208-G3 · 최근 10분 REST 접수 확인 뒤 Harold 「지금」
- 의미 바꿈: 예(통계 표의 기본 = 계정별 · 발신프로필 첫 저장이 확인 창 한 번으로 끝남 · C203 의 「원격 관리 미등록」 메일은 지움 · C203-G2 · C204 · C206 화면이 이때 함께 올라감)
- 기대: 런북 §3-1-b(services 새 파일 먼저 → services → middleware · workers → routes) → §3-2 대시보드 → 고객 배포자료에 엑셀 둘(ViTO-Result-Codes-Direct-v1.0.xlsx · ViTO-Result-Codes-QT-Migration-v1.0.xlsx)
- 확인: GW_DEPLOY_OK api 줄 수 · 새 PID 오류 0 · DB_MIGRATION_PENDING 0 · 콘솔 통계 「계정별」 · 배포자료 10칸 · 한줄로 4대 원격배포 판정 그대로
- ★1224 준비(노트북): 커밋 d735651 · 올릴 폴더 %TEMP%\gw-d735651(88개 · SHA256SUMS 앞 12자 e733bc1e3e64 · 엔진 523ec93cfc62 · 콘솔 manifest 1482c2b87522) · 관리 API = 24개(C203 15 + C208 9 · integrity-auditor.js 는 서버 것과 같아 다시 켜기 23번) · 서버 명령 여덟 = 가짜 서버 통과 · 등록 코드 30일 설정(C203-G2)은 넣지 않음(고객사 원격 관리를 접음 · 지금 값 7일 그대로)
- 결과: 1225 07:43:23 ~ 07:44:15 관리 API 24개 OK(첫 실행은 REST 10분 2건으로 스스로 멈춤 → Harold 결정으로 상한 100 · 서버 agent-control.js 는 0815 판이었음을 해시로 확인하고 새 판으로) · 07:45:05 콘솔 OK(manifest 1482c2b87522) · 07:45 결과코드집 둘 올림 · 유실 확인(07:33 ~ 07:46) = REST 발송 11건 전부 201 · 엔진 기록 11건 일치 · Agent 82건 · 멈춤 0 · 거절 0 · 502 = 결과 조회 1(10분마다 묻는 업체) + 원격 관리 하트비트 3 · 관리 API 오류 0 · 끊김 문자 0 · 남은 = 직원 확인표
- 되돌리기: API · 대시보드 옛 판(칸은 그대로)

> C202-DDL-1 · 배포 앞 · 새 표 셋 · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음) · 지우려면 DROP TABLE spam_fix_facts, spam_fix_probes, spam_fix_runs(고친 글 기록 · 기억이 사라짐)

### C209-DDL-1 · 배포 앞 · 제안 페이지에서 한 일(본 곳 · 누른 것) 칸 public_page_visits.events(기능 문서 docs/FEATURE-TEAM-PITCH.md 「제안 감시」)
- 카드: C209
- 단계: DDL
- 선행: 없음(빈 칸 하나 · 옛 코드는 이 칸을 읽지도 쓰지도 않는다)
- 의미 바꿈: 아니오(JBN 방문 기록 SQL 에는 이 칸이 없다 · 칸이 없을 때 새 코드 = 제안 페이지의 머문 시간 신호와 「제안 감시」 화면만 503 DB_MIGRATION_PENDING)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'public_page_visits' AND column_name IN ('slide_seconds', 'events') ORDER BY 1;
- 확인: 2줄(events jsonb YES · slide_seconds ARRAY YES)
- 결과: 1225 00:58 끝(Harold 서버 출력) · ALTER TABLE · 2줄 그대로(events jsonb YES · slide_seconds ARRAY YES)

```sql ddl:C209-DDL-1
SET lock_timeout = '3s';
ALTER TABLE public_page_visits ADD COLUMN IF NOT EXISTS events jsonb;
```

> C209-DDL-1 · 되돌리기 = 새 코드를 내린 뒤 ALTER TABLE public_page_visits DROP COLUMN IF EXISTS events; (남겨도 무해)

### C209-H1 · 한줄로 배포(제안 감시 메뉴 = IP · 본 곳 · 누른 것 · 여러 곳에서 열림 · 켜고 끈 이력 · 백엔드 + 프론트 · ENV 0)
- 카드: C209
- 단계: 한줄로 배포(저녁 · C207-H1 서버 배포가 끝난 뒤)
- 선행: C209-DDL-1 결과 · Codex approve · tsc 0 · 0 · 단위 전체 · 실 PG 전체 · 커밋 · push
- 의미 바꿈: 예(「감시 기록」 맨 위의 Team 제안 칸이 「제안 감시」 메뉴로 옮겨 감 · 맞춤 제안 주소와 Team 제안 페이지를 내줄 때 열람 기록 스크립트를 끼움 = 이미 나간 주소에도 그대로 적용 / JBN 방문 기록 · 발송 · 과금 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'withPitchRecorder'(utils/pitch-recorder.js 1 이상) · 토큰 없이 GET /api/admin/team-pitch/watch = 401 · WATCH_VIEWER_IDS 가 ceo 밖으로 넓혀져 있지 않음(이름 있음=0 이면 기본 ceo) · 재시작 뒤 에러 로그 새 줄 0
- 결과: 1225 01:13 끝(Harold 서버 출력) · HEAD=e56bfa9d · [verify-dist] 통과(.js 1010 · 두 판 4040 일치) · recorder 2 · watch 1 · 프론트 빌드 01:09:09(lazy 청크 66 실존) · loading 0 · soon 0 → reload 01:10:51 online · /health 200 · 토큰 없이 watch = 401 · WATCH_VIEWER_IDS 이름 0(기본 ceo) · 새 에러 줄 0(demo-data 안내 1줄뿐) · 남은 = 화면 확인
- 되돌리기: 옛 dist

### C210-H1 · 한줄로 배포(영상 스튜디오 모델 4명까지 · 모델마다 상품 칸 하나 · 옷은 AI · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C210
- 단계: 한줄로 배포(1226 오후 · 구현 때 「배포는 하지 않습니다」 → 같은 날 Harold 「배포 시작하자」)
- 선행: Codex approve · tsc 0 · 0 · 단위 전체 · 실 PG 전체 · 커밋 · push
- 의미 바꿈: 예(영상 스튜디오에서 모델 2명 이상 = 예시 없이 바로 만들기 · 새로 짜는 여러 명 대본 = 사람마다 옷 · 여러 명 엔진 글의 상품 없는 사람 문장 / 한 명 영상 · 크레딧 · 발송 · 과금 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'judgeCfOutfits'(utils/video-cf.js 1 이상 · utils/video-cf-jobs.js 1 이상) · 'cfCastReads'(routes/video-cf.js 1 이상) · 재시작 뒤 에러 로그 새 줄 0 · 화면 = 영상 스튜디오 모델 4명 → 드는 상품만 → 대본의 사람마다 옷(0 크레딧) → 시안 1편(50 크레딧)
- 결과: 1226 15:23 끝(Harold 서버 출력 · 1226 「배포 시작하자」) · 커밋 94cc4ff2(이 세션 17파일만) · push · 서버 pull 14:48 · 백엔드 build:safe 14:49 [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 build:safe 14:52(lazy 청크 66 실존) · loading 0 → reload 15:23:13 online · unstable 0 · /health 200 · 로그인 없이 /api/video-cf = 401 · dist judge 4 · 1 · reads 2 · 오늘 오류 기록 전체 = 새 종류 0(팝폰 자사몰 CORS blocked 3 = 지난 날들에도 있음 · app.ts 는 이번에 안 바뀜 / demo-data 안내) · 남은 = 화면 확인 · 4명 시안 1편(50 크레딧)
- 되돌리기: 옛 dist(사람마다 옷이 든 시안을 이미 맡겼으면 그 일이 끝난 뒤)

### C223-H1 · 한줄로 배포(제안 페이지 활동 기록 더 자세히 + 만나기 요청 받기 + 열람 문자에 회사 이름 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C223
- 단계: 한줄로 배포(재시작 = 고객 화면 10 ~ 15초 끊김)
- 선행: Codex approve · tsc 둘 0 · 단위 전체(push 관문) · 커밋(경로 지정) · push · ENV 없음(만나기 문자 = Harold 만 · ★1230 확정 · `PITCH_REPLY_PHONES` 안 넣음)
- 의미 바꿈: 예(이미 보낸 제안 주소와 Team 제안 페이지도 배포 뒤 방문부터 틀을 본 % · 틀 안 누름 · 영상 본 초가 남는다 · 열람 문자 제목에 회사 이름 / JBN 방문 · 로그인 감시 문자 · 운영 경보 글자 · 발송 · 과금 = 변화 0)
- 기대: OPS §2-2 순서(백엔드 빌드 → 프론트 빌드 → 적재 0 한 줄 → 재시작)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · /health 200 · dist grep 'hjlVisit'(utils/pitch-recorder.js 1) · 'pitch_reply'(utils/watch-alert.js 1) · 없는 주소로 POST /api/pitch/<0 서른둘>/reply = 404 JSON(nginx 가 POST 를 넘기는지) · 재시작 뒤 새 오류 0 · 화면 = 제안 감시 표에서 새 방문 한 줄
- 되돌리기: 옛 dist(남은 새 종류 기록은 옛 화면에서 「시도」 줄로 보임 · 지우지 않아도 됨)
- 결과: 배포 끝 1230 13:48:52 재시작(C220 과 함께 · 서버 HEAD 89cb650a) · rec 1 · reply 1 · online · unstable 0 · 재시작 뒤 38초 새 오류 0 · /health 200 · 없는 주소 만나기 요청 = 404 JSON · 깨진 본문 = 400 JSON(13:50 밖에서 직접 확인 = nginx 통과) · `PITCH_REPLY_PHONES` 안 넣음(Harold 만) · 남은 = 제안 감시 화면에서 새 방문 한 줄 · 단추를 눌러 문자 도착(폴라초이스 페이지 만들 때)

### C220-H1 · 한줄로 배포(모바일 DM · 메일 템플릿 첫 장면 17가지 + 희망 시간 남기기 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C220
- 단계: 한줄로 배포(재시작 = 고객 화면 10 ~ 15초 끊김 · 업무 시간 피함)
- 선행: 구현 Codex approve · tsc 둘 0 · 단위 전체 · 실 PG 전체 · 커밋 둘(예약 안전장치 → 장면 · 경로 지정) · push
- 의미 바꿈: 예(① 템플릿 창 = 상세 16 · 선물상자 · 캡슐이 빠지고 새 장면 17 · 예시 브랜드 = 한줄 이름 ② 설문 · 희망 시간을 「받은 사람만」으로 막을 수 있고 답을 DM 결과 화면에서 봄 ③ 새 첫 장면 템플릿의 차감 키에만 재료 지문 = 같은 시도라도 재료를 바꾸면 새 만들기로 셈(옛 템플릿 = 옛 키 그대로) / 이미 만든 DM · 메일 · 직접 만든 DM · Team 이 부르는 옛 목록 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'readLookPhotos'(utils/dm/dm-template-make.js 1 이상) · 'lookInputOf'(utils/dm/dm-template-build.js 1 이상) · 서버에 packages/backend/assets/dm-looks 그림 있음 · 로그인 없이 /api/dm/templates?set=2 = 401 · 재시작 뒤 에러 로그 새 종류 0 · 화면 = 템플릿 창 새 장면 · 「떠 있는 제품」 한 편(5크레딧) · 「누르는 메뉴판」 한 편(3크레딧) · 「예약 카드」를 내 번호로 보내 희망 시간 남기기 → DM 결과에서 답 보기 · 메일 한 통
- 되돌리기: 옛 dist(장면으로 만든 DM 은 옛 판에서 장면이 빈 첫 화면으로 보임 → 장면만 되돌릴 때는 1차 묶음 커밋으로 빌드)
- 결과: 배포 끝 1230 13:48:52 재시작(업무시간 · Harold 「함께 배포」 · 「아냐 하자」 · 13:26 조회 적재 0 · fixing 0 · 두 시간 안 예약 0 · 재시작 직전 다시 0) · C223 + C220 한 번에 · HEAD 89cb650a(1차 묶음 f1725dc2 → 장면 89cb650a) · push 관문 단위 15,967건 · readLookPhotos 2 · lookInputOf 2 · slotOpen 1 · dm-looks 5 · 화면 그림 50 · 로그인 없이 set=2 401 · 새 그림 둘 밖에서 받아 크기 같음 · online · unstable 0 · 재시작 뒤 38초 새 오류 0(그 뒤는 안 봄) · 남은 = 화면(템플릿 창 · 떠 있는 제품 한 편 · 메뉴판 한 편) · 예약 카드 문자 1건 → 답 보기 · 메일 한 통

### C229-H1 · 한줄로 배포(해가 바뀌면 낡는 나이 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C229
- 단계: 백엔드 빌드 · 재시작
- 선행: tsc 0 · 백엔드 시험 전체 통과 · 실 PG 162파일 1544건 통과(0102 17:04) · Codex approve · 커밋 · push · 발송 적재 0 확인 뒤 재시작 · 저녁(재시작 뒤 90초부터 저장된 나이 약 147만 명을 5,000명씩 고친다)
- 의미 바꿈: 예(연령 타겟 · 연령 통계 카드 · 인앱 · 여정의 나이 = 올해 − 태어난 해 · 메트로시티 · 아난티 고객 나이 한 살 오름 · 파일로 올린 고객은 생일이 안 지났으면 한 살 많아짐 / 발송 · 과금 변화 0)
- 기대: git pull → 백엔드 build:safe → loading 0 · fixing 0 · video 0 → pm2 reload → 기록에 「나이 바로잡기 N명 · 남음 0명」
- 확인: 서버 HEAD · [verify-dist] 통과 · online · 서버 안 `127.0.0.1:3000/health` 200 · 기록 한 줄(걸린 시간 포함) · 나이 조회 다시 = behind1 0 · band_diff 0(나이만 있는 444명 그대로)
- 되돌리기: 옛 dist(고친 나이는 그대로 두어도 맞다)

### C228-H1 · 한줄로 배포(사용 설명서 글 새로 쓰기 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C228
- 단계: 백엔드 빌드 · 프론트 빌드 · 재시작
- 선행: 도움말 시험 6파일 134건 · frontend tsc 0 · Codex approve · 커밋 · push · 발송 적재 0 확인 뒤 재시작
- 의미 바꿈: 예(도움말 · 기능 안내 글이 바뀜 · 요금제 변경 창 버튼이 도움말을 엶 · `hanjul.ai/manual/` 옛 파일이 사라짐 / 발송 · 과금 변화 0)
- 기대: git pull → 백엔드 build:safe → 프론트 build:safe → loading 0 · fixing 0 · video 0 → pm2 reload
- 확인: 서버 HEAD · [verify-dist] 통과 · online · health 200 · `grep -c '실패 시 문자' packages/backend/dist/content/feature-catalog.js` ≥ 1 · `ls packages/frontend/dist/manual` 없음 · 화면 = 도움말에서 「예약」 검색 · 요금제 변경 창 「사용법 보기」
- 되돌리기: 옛 dist
- 결과: 배포 끝 0102 15:32(62ab9123 · Harold) · 첫 push 는 막힘 = 이 원장 §0 에 C228 줄이 없어 deploy-ledger-parse 1건 실패 → 채우고 다시 push 통과(전체 시험 965파일) · 백엔드 [verify-dist] 통과 · 프론트 51.57초 · lazy 67건 · loading 0 · fixing 0 · video 0 → reload 15:32:47 · online · restarts 8 · unstable 0 · 재시작 뒤 46초 새 오류 0 · 새 글 1 · 2 · dist/manual 0 · `hanjul.ai/manual/` 옛 파일 내려감(첫 화면 3630바이트가 나옴) · ⚠ `https://hanjul.ai/health` 는 백엔드가 죽어도 200(SPA 첫 화면) → 확인은 서버 안 `127.0.0.1:3000/health` 또는 `/api/…` 401 JSON 으로 · 남은 = 실제 화면(도움말 · 요금제 변경 창) 한 번

### C227-H1 · 한줄로 배포(Team 이 지난 발송을 읽는 길 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C227
- 단계: 백엔드 빌드 · 재시작
- 선행: Codex 2R approve · backend tsc 0 · 다리 단위 19 · 실 PG 17 통과 · 커밋 · push · **Team(T28) 배포 뒤 아무 때나**(Team 은 「지난 발송」을 켠 업체에서만 이 길을 부른다 · 처음 값 꺼짐) · 발송 적재 0 확인 뒤 재시작
- 의미 바꿈: 아니오(새 읽기 길 하나 · 발송 · 과금 · 기존 길 변화 0)
- 기대: git pull → 백엔드 build:safe → loading 0 · fixing 0 · video 0 → pm2 reload
- 확인: 서버 HEAD · online · health 200 · `grep -c pastFor packages/backend/dist/utils/team-results.js` ≥ 1 · 그 뒤 Team 「업체」에서 지난 발송을 켜고 고객사 관리자 화면에서 한 번
- 되돌리기: 옛 dist(Team 에서 지난 발송을 끄는 것으로 충분)
- 결과: 배포 끝 0102 05:55(4ae65b42 · 백엔드만 · 토요일 새벽 Harold 「지금 배포 시작」) · 첫 push 는 막힘 = 다리 파일이 바뀌어 실 PG 전체 도장이 낡음(4건) + 다른 창의 미커밋 글 「장문」(1건) → `npm run test:pg` 161파일 1539건 통과 · 그 창이 LMS 로 고침 → 다시 push 통과 · `[verify-dist]` .js 1024개 · 4097개 파일 일치 · 재시작 05:55:07 · online · restarts 7 · unstable 0 · health 200 · pastFor 3 · /v1/past 2 · 새 오류 0(가상 자료 안내 1줄) · 바깥에서 `POST /internal/team-bridge/v1/past` = 405(웹 서버가 막음) · 남은 = Team 「업체」에서 지난 발송을 켜는 업체가 생기면 고객사 관리자 화면에서 한 번 확인

### C226-H1 · 한줄로 배포(로그인 화면 연말 · 신년 인사 창 · 프론트만 · DDL 0 · ENV 0)
- 카드: C226
- 단계: 프론트 빌드(재시작 없음 · 발송 영향 0)
- 선행: Codex 시안 2R · 구현 2R approve · frontend tsc 0 · 프론트를 훑는 시험 76파일 2,424건 · 로그인 관련 시험 통과 · 로컬 배포본 빌드에서 자정 바뀜 실측 · 커밋 · push
- 의미 바꿈: 예(1-8 밤 12시까지 약관 · 인증 안내 창 대신 인사 창 · 그 뒤 저절로 종전)
- 기대: git pull → 프론트 build:safe(백엔드 빌드 · 재시작 0)
- 확인: 서버 HEAD · 프론트 [atomic-build] 성공 · lazy 게이트 통과 · hanjul.ai 로그인 화면에 2026 丙午年 창 · 1-1 아침 2027 丁未年 창
- 되돌리기: 옛 dist
- 결과: 배포 끝 1231 09:36(91e00231 · 프론트만 · 재시작 없음 · Harold 「발송상태보고 해도돼」 · 09:33 loading 0) · 프론트 48.0초 · lazy 67건 · 비literal 0 · 운영 hanjul.ai 실측 09:37 = PC · 휴대폰 연말 창 · 화면 오류 0 · 시계를 바꿔 보니 1-1 0시 신년 · 1-9 0시 약관 창 · sys.hanjullo.com 안 뜸 · 남은 = 1-1 아침 실제 화면 한 번 확인

### C225-G1 · 비토 게이트웨이(대체발송된 알림톡 원본 = 통계에 실패 1건) + 12월 앞부분 한 번 고치기
- 카드: C225
- 단계: 게이트웨이 바이너리(재시작) → .65 추출(읽기만) → .62 보기만 → .62 쓰기
- 선행: 구현 Codex approve · paystats 실 PG 통과 · 게이트웨이 저장소 커밋 · push(내 파일 = internal/gateway/paystats 넷 · scripts/gw/c225-* 둘 · status/BUG_HISTORY.md 만) · **C225 만 따로 배포**(이관 세션이 나란히 보내기 4f87c47 을 1231 03:31 에 먼저 배포함 · 운영 GW_PARALLEL_LANES=enforce 라고 그 세션이 알림 · 서버 확인은 배포 첫 단계에서) → C225 커밋 → `out/1231c-build.sh` 로 빌드(C225 가 커밋되지 않았으면 멈춤 · 스위치 줄은 다시 넣지 않음) · 시각 = Harold · **12월 정산서 발행 전**
- 의미 바꿈: 예(에이전트 통계의 알림톡 줄에 실패가 생기고 전송 수가 그만큼 늘어남 · 성공 수 · 청구 금액 그대로)
- 기대: 게이트웨이 저장소 status/DEPLOY-RUNBOOK.md 의 scripts/gw 순서 · 배포 앞과 뒤 어느 때 고침 SQL 을 돌려도 두 번 더하지 않는다(행 수로 판정)
- 확인: 보기만 출력의 stop_rows 0 → 쓰기 출력의 wrote = fix_rows · ok_same · ready_same → 유에스소프트(V0035) 12-23 알림톡 = 전송 176 · 성공 170 · 실패 6
- 되돌리기: 옛 바이너리 + 보기 출력(고치기 전 네 값)으로 두 칸 되돌림
- 결과: 배포 끝 1231 04:26:14(439e951 · `GW_DEPLOY_OK gateway` · 재기동 전 2분 접수 0 · SENDING 0 → 0 · 새 PID 6분 ERROR 0 · 9443 · 9444 · Agent 연결 29 · 첫 적재 390줄 실패 0) · 12월 앞부분 = 04:35 추출(30일 한 번에는 60초를 넘어 하루씩 21번) → 05:00 보기(51 · 3 · 0) → 05:02 쓰기 51줄 · 성공 합계 63,719 그대로 · 12-01 ~ 12-30 알림톡 실패 = 대신 나간 문자 수와 발송ID 다섯 모두 맞음(13,449) · V0035 12-23 = 176 / 170 / 6 · 통계 표가 MyISAM 이라 고침 SQL 을 되돌리기에 기대지 않게 고침(Codex approve · 고친 SQL 둘은 게이트웨이 저장소 미커밋)

### C225-H1 · 한줄로 배포(라인 없는 회사 = 접수하지 않음 + 라인 지우기 대신 끄기 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C225
- 단계: 한줄로 배포(재시작 = 고객 화면 10 ~ 15초 끊김 · 업무 시간 피함)
- 선행: 구현 Codex approve · tsc 둘 0 · 단위 전체 16,035 · 실 PG 전체 1,536 통과(1231 04:03) · 커밋(내 파일만 = routes 셋 · utils 여덟 · 화면 넷 · 시험 다섯 = 20 · 스팸 문안 세션의 spam-fix 파일 일곱은 담지 않음) · push
- 의미 바꿈: 예(① 라인이 비어 있는 활성 회사 47곳은 어느 길로도 발송 접수가 안 됨 = 지금도 문자는 안 나가고 돈만 걷히던 것 · 11-25 뒤 그 회사들의 발송 0 ② 쓰는 고객사 · 사용자가 있는 라인과 테스트 · 인증 라인은 끌 수 없음 ③ 라인 「삭제」 없음 ④ 라인이 있는 회사 · 직접발송 = 그대로)
- 기대: OPS §2-2 순서
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · /health 200 · dist grep 'LINE_GROUP_NOT_SET'(utils/sms-queue.js · utils/direct-send-core.js · routes/dm.js 1 이상) · 재시작 뒤 새 오류 0 · 화면 = 설계서 §5-2 직원 확인표
- 되돌리기: 옛 dist
- 결과: 배포 끝 1231 05:13:36 재시작(f6723e48 · C202-H11 과 C225-H1 을 한 번에 · Harold 「함께배포하는게 낫지않냐?」) · push 앞 단위 전체 통과 · [verify-dist] 통과(.js 1024 · 두 판 4097 일치) · 프론트 47.4초 · lazy 67건 · 재시작 앞 loading 0 · fixing 0 · video 0 · online · unstable 0 · health 200 · 재시작 6분 뒤까지 새 오류 0줄(시험 자료 안내 1줄뿐) · LINE_GROUP_NOT_SET 3 / 1 / 1 · onInsert 2 / 1 · 화면 「발송 안 됨」 1 · 남은 = 직원 확인표(설계서 §5)

### C224-H1 · 한줄로 배포(영상 스튜디오 새 예시 + 움직이는 상품 CF + 이름 글씨 색 + 옛 예시 브랜드 정리 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C224
- 단계: 한줄로 배포(재시작 = 고객 화면 10 ~ 15초 끊김 · 업무 시간 피함)
- 선행: 구현 Codex approve · tsc 둘 0 · 단위 전체 · 실 PG 전체 · 커밋 둘(읽는 쪽 → 새 내용 · 첫 커밋에 들어가는 두 파일 = scratch/c224/commit1) · push · 재시작 직전 대기 중인 영상 초안 0건
- 의미 바꿈: 예(① 스튜디오 예시 = 한줄 브랜드 새 영상 · 예시의 모델이 골라진 채 열림 ② 상품 CF 처음 값 = 움직이는 연출(look move) · 차분한 연출은 고르면 그대로 ③ 이름 글씨 = 마지막 장면이 어두우면 흰색 ④ 컷 세기 = 대본이 컷을 둔 시각의 약한 바뀜도 셈(지금 통과하는 영상 = 그대로) ⑤ 상품 CF 화면 검사 = 컷마다 고객 사진과 견줌(두 연출 · 열림 · 사라짐 · 생김 · 다른 모양이 한 컷 내내 보이면 탈락 = 0크레딧) ⑥ 행사 페이지 · 인앱 · JBN · 소개 창 예시 이름과 그림 / 저장된 옛 행사 초안 · 옛 인앱 그림 주소 · look 없는 옛 의뢰 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → **인앱 예시 일곱 장 만들기(scripts/inapp-examples.ts make 7 새 id 여섯 · 약 1,500원)** → 프론트 build:safe → 적재 0 · 살아 있는 영상 일 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'pickSceneCuts'(utils/video-cf.js 1 이상) · 'showsPeople'(utils/video-cf-product.js 1 이상) · 'judgeProductShape'(utils/video-cf-mark.js · utils/video-cf-jobs.js 1 이상) · /hub/video/hj-beauty-jian.mp4 200 · 옛 /hub/video 예시 주소 200 · /api/event-pages/assets/hj-serum 200 · /api/event-pages/assets/kyeolon-serum(옛 이름) 200 · 재시작 뒤 에러 로그 새 종류 0 · 화면 = 영상 스튜디오 입구 · 상품 CF 예시 여섯 소리 · 평범한 상품 사진으로 움직이는 CF 초안 한 편(50크레딧) · 옛 행사 페이지 초안 하나 열기 · 인앱 예시 목록
- 되돌리기: 이 배포의 첫 커밋으로 빌드(옛 파일 · 새 파일이 다 있어 새 판에서 저장한 초안도 그대로 열림) · 옛 dist 로 바로 되돌리면 새 이름 그림을 쓴 행사 초안의 예시 그림이 안 보임
- 결과: 배포 끝 1231 00:34:23 재시작(Harold 「시험 끝나면 커밋하고 배포 시작하자」 · 00:12 조회 적재 0 · fixing 0 · 두 시간 안 예약 0 · 재시작 직전 문자 · 스팸 · 영상 모두 0) · HEAD 3921e878(첫 커밋 = 되돌리기 기준 151d655d) · [verify-dist] 1,024개 통과 · cuts 2 · people 2 · shape 3/1 · shows 1 · online · unstable 0 · 재시작 뒤 2분 새 오류 0(데모 자료 알림 1) · 밖에서 새 자산 49개 = 노트북 파일과 크기 같음 · 옛 예시 영상 다섯 · kyeolon-serum 200 · 인앱 예시 일곱 장 200(만듦 7 · 실패 0 · ⚠ hj-beauty-sheet 의 「한줄뷰티」가 「한졸」로 찍혀 획만 지운 그림으로 바꿔 올림 · 원본 = Downloads/c224-inapp) · 배포 전 실 PG 1회차 한 건 걸림 = direct-send-load-tx-1110 시험이 완료 표시만 보고 기록 지우기 전에 확인(발송 코드 결함 아님 · 다시 돌려 1,527 통과) · 남은 = Harold 화면 확인

### C222-H1 · 한줄로 배포(수집 스크립트 파일 주소 셋 = 출처 검사 앞으로 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C222
- 단계: 한줄로 배포(재시작 = 고객 화면 10 ~ 15초)
- 선행: Codex 1R approve · backend tsc 0 · 단위 전체(push 관문) · 커밋 · push
- 의미 바꿈: 예(허용 목록 밖 출처가 우리 SDK 파일을 받을 수 있다 = 원래 공개 파일 · 그 밖의 주소는 그대로)
- 기대: OPS §2-2 순서(프론트 빌드 없음)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · /health 200 · 파일 주소 셋에 Origin 을 붙여 200 + Access-Control-Allow-Origin: * · 시험 몰 hanjulai 에 스크립트 등록 「tag done」
- 되돌리기: 옛 dist
- 결과: 배포 끝 1230 10:41:30 재시작(업무시간 · Harold 「문자 상황보고 아예 배포해도돼」 · 조회 10:35 적재 0 · fixing 0 · 11시 예약 둘 = 이미 적재) · C214 + C222 한 번에 · HEAD 75ec66ff · [verify-dist] 통과(.js 1021 · 두 판 4085 일치) · 프론트 49.3초 · lazy 67건 · online · unstable 0 · /health 200 · 새 오류 0 · 주소 셋(/api/cafe24/sdk · /api/cdp/sdk · /sdk · v0.3.9)에 Origin: https://example.com = 200 + Access-Control-Allow-Origin: * · 시험 몰 hanjulai 등록 script_no 1798595054243631 「tag done」 10:44 · 남은 = 스크립트 빠진 고객사 몰 조회 · 채우기(스팸자동화 세션)

### C218-H1 · 한줄로 배포(여정 · 자동 마케팅 실행 크레딧 = 하나당 한 달 최대 100 + 켜기 창 안내 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C218
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex approve · backend · frontend tsc 0 · 실 PG 전체 · 단위 전체(push 관문) · 커밋 · push
- 의미 바꿈: 예(한 달에 10번 넘게 보내는 여정 · 자동 마케팅만 덜 걷는다 · 100 을 채운 달은 잔액 0 이어도 계속 나간다 · 이미 100 을 넘긴 달은 배포한 때부터 0 이고 돌려주지 않는다 · 처음 켜기 200 · 개수 제한 없음은 그대로)
- 기대: OPS §2-2 순서 · 배포 앞에 최근 90일 실행 크레딧 조회(설계서 §4)로 줄어드는 양을 적어 둔다
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · /health 200 · dist grep 'operationPaidInMonth'(utils/ai-credit-tx.js 1 이상) · 재시작 뒤 새 오류 0 · 화면 = 여정 켜기 창에 「한 달 최대 100크레딧」
- 되돌리기: 옛 dist(그 뒤 발송부터 다시 날마다 10 · 원장 변화 없음)
- 결과: 배포 끝 1229 17:17 재시작(업무시간 · Harold 「발송상태보고 그냥 배포할까?」 · 조회 16:51 적재 0 · 재시작 직전 loading 0 · fixing 0) · HEAD 98696986 · [verify-dist] 통과(.js 1012 · 두 판 4048 일치) · 프론트 build:safe 성공 · online · unstable 0 · /health 200 · 재시작 31초 뒤 새 오류 0줄 · dist operationPaidInMonth 1 · OPERATION_MONTHLY_CAP = 100 1 · 배포 앞 조회(90일) = 10월 190(회사 1) · 11월 820(여정 660 · 회사 3 + 자동 마케팅 160) · 12월 290(여정 240 + 자동 마케팅 50) → 최대 100 이었다면 줄었을 양은 많아야 740 · 남은 = 화면 확인(여정 켜기 창)

### C221-H1 · 한줄로 배포(배송 시작 알림톡의 값 + 웹훅이 아주 많은 몰의 알림 연결 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C221
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 5R approve · backend · frontend tsc 0 · 실 PG 전체 · 단위 전체(push 관문) · 커밋(경로 지정) · push
- 의미 바꿈: 예(웹훅이 100개를 넘는 몰 = 우리 이름으로 찾아 빠진 주제를 만든다 · 송장번호 없이 배송 신호가 오는 회사 = 배송 시작에 주문번호 · 상품명 · 주문금액을 고르고 운송장번호 템플릿은 막힌다 · 알림톡 변수는 고른 시작 시점의 칸에 다시 이어진다 · 켜져 있는 자사몰 「주문 완료」 계열 여정의 #{주문번호} · #{상품명} 이 빈칸에서 실제 값으로 바뀐다)
- 기대: OPS §2-2 순서 · 백엔드 빌드 → 프론트 빌드 → 재시작 → 4분 뒤 첫 수집 회차가 이로이로도쿄 웹훅 둘을 만든다
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · /health 200 · 재시작 뒤 새 오류 0 · 이에스 네 몰 meta.woo_webhook_ids 전부 여섯 · 화면 = 정보 알림 만들기 → 배송 시작
- 되돌리기: 옛 dist(새로 만든 웹훅 둘은 남아도 무해 = 받는 코드가 이미 있다)
- 결과: 배포 끝 1229 17:17 재시작(업무시간 · Harold 「발송상태보고 그냥 배포할까?」 · 조회 16:51 적재 0 · 재시작 직전 loading 0 · fixing 0) · HEAD 98696986 · [verify-dist] 통과(.js 1012 · 두 판 4048 일치) · 프론트 build:safe 성공 · online · unstable 0 · /health 200 · 재시작 31초 뒤 새 오류 0줄 · dist WOO_WEBHOOK_NAME 3 · shippedEventKeys 1 · order_no 1 · 단위 전체 15,873건 · 실 PG 전체 1,488건 · 17:22:06 이로이로도쿄 「웹훅 복구 새로 만듦 2」 · 17:23:00 네 몰 성공 4 · 주문 647건 · 실패 0 · 네 몰 웹훅 전부 6 → 통과 · 남은 = 화면(배송 시작)

### C217-H1 · 한줄로 배포(우커머스 여정 = 신규 가입 · 배송 시작 · 결제 안 한 주문 · 몰마다 구분 + suran 제안 메뉴 켜기 + 가상 고객 더하기 · 백엔드 + 프론트 · DDL 1(배포 뒤) · ENV 2(가상 고객))
- 카드: C217
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex approve · backend · frontend tsc 0 · 단위 전체 · 실 PG 전체 · 커밋(경로 지정) · push
- 의미 바꿈: 예(우커머스 회원의 가입 시각이 고객 행에 들어가 「신규 가입」 여정이 열린다 · 배송 상태 주문마다 「배송 시작」 신호 한 번 · 「결제 안 한 주문」 시작 추가 · 분류코드가 붙은 담당자의 여정은 자기 몰에서 일어난 사건만 받는다 · 배송 시작 여정 = 주문마다 다시 받는다(그 신호를 서버로 보내던 자사몰도 같음) · 우커머스 웹훅에 주문 삭제가 더해진다(쓰기 권한 키의 몰은 30분 점검이 자동으로 만듦) · 주문과 결제가 같은 초에 온 우커머스 주문도 결제로 바뀐다 · 분류코드 담당자의 장바구니 문자 = 자기 몰 상품 · 고객사 목록의 제안 메뉴 단추 = suran 도 보임 / 관리자 여정 · 카페24 · 직접발송 · 과금 = 변화 0)
- 기대: OPS §2-2 순서 · 백엔드 빌드 → 프론트 빌드 → 재시작 → C217-DDL-1
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · /health 200 · 재시작 뒤 새 오류 0 · 이에스 = custom_order_shipped 가 쌓이는가 · joined_at 이 채워지는가 · 네 몰의 웹훅이 여섯 개가 되는가(meta.woo_webhook_ids)
- 되돌리기: 옛 dist
- 결과: 2026-12-29 12:42:44 재시작(점심 · Harold 지시 · loading 0 · fixing 0) · HEAD 3135cbce · [verify-dist] 통과 · online · /health 200 · 표식 다섯 전부 있음 · 단위 전체 15,855건(push 관문) · 오류 줄 = 이로이로도쿄 수집 연결 실패 2(재시작 뒤가 아니라 그날 전체를 센 수 = 시각 견주기의 T · 빈칸 차이 · 두 번째 재시작 뒤에도 2 그대로) · 가상 고객 = ENV SYNTHETIC_DATA_COMPANY_IDS 에 d284960d 더함 → 스크립트 --keep 점검(고객 6 · 실제 번호 6 · 구매 0 · 에이전트 0) → --keep --apply = 고객 3,000 · 구매 13,477 → SYNTHETIC_SYNC_KEYS 3개 → 12:51:18 재시작 → 12:52 그날 몫 98명(고객 3,104 · 구매 13,710) · 12:52 확인 = 웹훅 여섯(일본이모 · 렌즈고고 · 렌즈007) · 이로이로도쿄 4(그 회차 앞) · 배송 시작 신호 527 · 결제 대기 2 · 가입 시각 2

### C217-DDL-1 · journeys 시작 사건 CHECK 25값(「결제 안 한 주문」 cdp.order_unpaid 하나 추가) · 배포 뒤
- 카드: C217
- 단계: DDL
- 선행: C217-H1 · 실행 전 지금 정의 대조 = SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'journeys_trigger_event_registered'; 가 24값(C178-DDL-1 값)인가
- 의미 바꿈: 아니오(값 하나 추가만 · 옛 코드는 새 값을 쓰지 않는다 · 그 전 = 「결제 안 한 주문」 여정 저장만 503 DB_MIGRATION_PENDING · 배송 시작 · 신규 가입 · 기존 여정 영향 0)
- 기대: 서버 psql 에서 아래 블록 · 확인 = 같은 pg_get_constraintdef 조회
- 확인: 25값(cdp.order_unpaid 포함) · 이름 그대로
- 되돌리기: 「결제 안 한 주문」 여정이 없을 때만 24값으로 같은 방식 교체(남겨도 무해 = 값 추가)
- 결과: 2026-12-29 12:44 Harold 서버 출력 = 앞 24 · 0 → ALTER 2 · COMMIT → 뒤 25 · 1

```sql ddl:C217-DDL-1
SET lock_timeout = '1s';
BEGIN;
ALTER TABLE journeys DROP CONSTRAINT IF EXISTS journeys_trigger_event_registered;
ALTER TABLE journeys ADD CONSTRAINT journeys_trigger_event_registered CHECK (trigger_event IN ('customer.created','purchase.first','cdp.purchase','purchase.product','customer.dormant','customer.dormant_return','customer.cycle_lapsed','customer.grade_changed','customer.birthday_approaching','customer.points_expiring','cdp.cart_abandon','custom_order_shipped','cdp.browse_no_purchase','cdp.order_unpaid','custom_order_paid','custom_order_deposit_pending','custom_order_return_requested','custom_order_refunded','custom_restock_interest','custom_member_joined','cdp.reservation_created','reservation.visit_dn','reservation.visit_done','custom','journey.after'));
COMMIT;
```

### C214-DDL-1 · 배포 앞 · 음원 스튜디오 표 ai_audio_jobs(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §6)
- 카드: C214
- 단계: DDL
- 선행: 없음(새 표 하나 · 옛 코드는 이 표를 모른다 · 외래키 둘 = companies(id) · users(id))
- 의미 바꿈: 아니오(빈 표 · 새 코드는 표가 없으면 음원 길만 503 DB_MIGRATION_PENDING 「ai_audio_jobs」 · 음원을 고르지 않은 영상은 읽지 않음)
- 기대: 서버 psql 에서 아래 블록 · 확인 = SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'ai_audio_jobs' ORDER BY ordinal_position; · SELECT indexname FROM pg_indexes WHERE tablename = 'ai_audio_jobs';
- 확인: 칸 18줄 · 0행 · 색인 넷(ai_audio_jobs_pkey · ai_audio_jobs_attempt_key_key · ai_audio_jobs_company_idx · ai_audio_jobs_company_live_uq)
- 되돌리기: DROP TABLE ai_audio_jobs;(만든 음원 기록이 사라짐 · 파일은 uploads/audio-studio 에 남음 · 영상에 넣은 음악은 영상 폴더 사본이라 그대로)
- 결과: 2026-12-28 17:25 · Harold 서버 출력 = SET · CREATE TABLE · CREATE INDEX 2 · 칸 18 · 색인 넷(attempt_key_key · company_idx · company_live_uq · pkey) · 0행

```sql ddl:C214-DDL-1
SET lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS ai_audio_jobs (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('bgm', 'song', 'voice')),
  attempt_key text NOT NULL UNIQUE,
  state text NOT NULL DEFAULT 'making' CHECK (state IN ('making', 'saved', 'failed')),
  title text NOT NULL,
  brief jsonb NOT NULL,
  takes jsonb NOT NULL DEFAULT '[]'::jsonb,
  credits integer NOT NULL DEFAULT 0,
  error_code text,
  error_text text,
  tries integer NOT NULL DEFAULT 0,
  holder text,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS ai_audio_jobs_company_idx ON ai_audio_jobs (company_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ai_audio_jobs_company_live_uq ON ai_audio_jobs (company_id) WHERE state = 'making';
```

### C216-H1 · 한줄로 배포(슈퍼관리자 크레딧 사용 이력 = 이름으로 찾기 · 못 찾음 안내 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C216
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 2라운드 approve(지적 1 · 0 · 고침 · gpt-6.3-astra high · 하위 0) · backend · frontend tsc 0 · 백엔드 전체 단위 15,839건 · 실 PG 전체 156파일 1,471건 통과(첫 회 c133-split 1건 = 시험 그릇 시계 헛실패 · 다시 돌려 전부 통과) · 모의 서버 화면 = 이름 · 없는 이름 · 서버 실패 · 늦은 답 · 쪽 넘김 맞음 · 커밋(경로 지정 · scratch/b1228/paths.txt) · push
- 의미 바꿈: 예(슈퍼관리자 크레딧 관리 탭의 찾기 칸만 = 회사 이름 · 사용자 이름 · 아이디 · 회사 ID / 고객 화면 · 크레딧 차감 · 발송 · 과금 = 변화 0)
- 기대: OPS §2-2 순서 · 백엔드 빌드 → 프론트 빌드 → 재시작
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · grep 'company_name ILIKE'(dist/utils/ai-credit.js 1) · /health 200 · 로그인 없이 /api/admin/credit-transactions-all = 401 · 재시작 뒤 새 오류 0 · 화면 = 「임은지」 조회 → 그 사람이 쓴 줄 · 없는 이름 → 안내
- 되돌리기: 옛 dist
- 결과: 배포 끝 1229 00:42(4b278c28 · 11 files) · push 앞 단위 15,839건 통과 · [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 47.7초 · lazy 66건 · 재시작 앞 loading 0 · fixing 0 → reload 00:42:31 online · unstable 0 · health 200 · 로그인 없이 = 401 · company_name ILIKE 1 · 이 기능의 새 오류 0(104초 시점) · 남은 = 화면(「임은지」 조회)

### C215-H1 · 한줄로 배포(Team 제안 페이지 새로고침 · 다시 열기 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C215
- 단계: 한줄로 배포(C214 와 따로 · 재시작 = 고객 화면 10 ~ 15초 끊김 · 업무 시간 피함)
- 선행: Codex approve · tsc 0 · 단위 전체 · 실 PG 전체 · 커밋(경로 지정 5파일) · push
- 의미 바꿈: 예(받은 IP 에서 이미 쓴 · 시간 지난 주소를 다시 열면 404 대신 내용 없는 다시 여는 화면 → 로그인한 브라우저면 새 주소로 저절로 열림 · 제안 감시 = 곧바로 다시 열린 막힘은 열람 한 줄 / 다른 IP · 꺼진 업체 · 사무실 밖 · 로그인 없음 막기 · 감사 기록 · 문자 · 발송 · 과금 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'TEAM_PITCH_REOPEN_PAGE'(routes/team-pitch.js 1 이상 · utils/team-pitch.js 1 이상) · 'REOPEN_MS'(utils/pitch-watch.js 1 이상) · 틀린 주소 /api/team-pitch/view/x = 404 · 재시작 뒤 에러 로그 새 종류 0 · 화면 = Team 한줄로 메뉴로 연 뒤 새로고침(F5) → 다시 열림 · 제안 감시에 막힘 줄 없음
- 되돌리기: 옛 dist
- 결과: 배포 끝 1228 22:15(8ecdfa42 · C202-H9 와 C215-H1 을 한 번에) · [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 47.5초 · lazy 66건 · 재시작 앞 loading 0 · fixing 0 → reload 22:15:27 online · unstable 0 · health 200 · TEAM_PITCH_REOPEN_PAGE 1 · REOPEN_MS 2 · 틀린 주소 = 404 · 이 기능의 새 오류 0(46초 시점) · 남은 = 화면(Team 한줄로 메뉴로 연 뒤 F5 → 다시 열림 · 제안 감시에 막힘 줄 없음)

### C214-H1 · 한줄로 배포(영상 스튜디오 2 = 로고 바로잡기 · 상품만 나오는 CF · 음원 스튜디오 · 음악 바꾸기 · 백엔드 + 프론트 · DDL 1 · ENV 2)
- 카드: C214
- 단계: 한줄로 배포(재시작 = 고객 화면 10 ~ 15초 끊김 · 업무 시간 피함)
- 선행: C214-DDL-1 실행 출력 확인 → 음원 엔진 소리 확인(서버 명령 · 유료 약 0.1달러 · 열쇠 값 출력 0) → 예시 소리 만들기(.62 · 스크래치 audio-examples-make.js · 유료 약 3,200원 · Harold 승인 1228) → 노트북으로 받아 종류마다 하나 고르기(Harold) → 노트북에서 packages/backend/scripts/import-audio-examples.ts 로 넣기(「예시 열둘 모두 소리가 있음」) → 서버 ENV 두 줄(AUDIO_STUDIO_MUSIC_MODEL=lyria-4 · AUDIO_STUDIO_TTS_MODEL=gemini-3.8-flash-tts · 값은 소리 확인에서 실제로 된 이름으로) → 커밋(경로 지정) · push
- 의미 바꿈: 예(① 상품 로고가 읽히는 영상 = 로고 자리 · 방향을 글로 적고 로고 확대 사진을 한 장 더 보냄 · 완성 원본의 로고가 사진과 다르면 차감 없이 「못 만듦」 ② 사진을 올리면 상품만 남김 ③ 완성 요청에 확인한 파일의 지문이 필요(옛 화면을 켜 둔 채면 새로고침 안내) ④ 함께 싣는 고침(Harold 1229 「함께 고치기」) = 템플릿으로 만든 DM 의 편집 화면에 고칠 칸이 나옴(BUGS B-1229-T1 · `/api/dm/tpl-render`) / 로고가 없는 상품 · 예시 · Team 접수 꼴 · 크레딧 50 · 150 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · 로그인 없이 /api/audio-studio/quote = 401 · dist grep 'tplRenderOf'(routes/dm.js · utils/dm/dm-template-blocks.js 각 1 이상) · 'C-6'(utils/video-cf-tools.js 또는 video-cf-mark.js 1 이상) · 재시작 뒤 에러 로그 새 종류 0 · 화면 = 템플릿으로 만든 DM 편집 → 템플릿 블록을 누르면 사진 · 글 · 값 칸이 나옴 · 음원 스튜디오에서 배경음악 한 번(10크레딧) → 「영상에 쓰기」 → 상품만 나오는 CF 초안 한 편(50크레딧) → 로고 나란히 · 음악 바꾸기 · 모델 CF 셔츠 초안 한 편(50크레딧)의 로고 방향
- 되돌리기: 옛 dist(표 ai_audio_jobs 는 남겨도 옛 코드가 모름) · 음원 · 상품 CF 만 끄기 = ENV 두 줄 지우고 재시작(모델 CF 는 그대로)
- 결과: 배포 끝 1230 10:41:30 재시작(업무시간 · Harold 「문자 상황보고 아예 배포해도돼」 · 조회 10:35 적재 0 · fixing 0 · 11시 예약 둘 = 이미 적재) · C214 + C222 한 번에 · HEAD 75ec66ff · [verify-dist] 통과(.js 1021 · 두 판 4085 일치) · 프론트 49.3초 · lazy 67건 · online · unstable 0 · /health 200 · 새 오류 0 · tplRenderOf 1 · C-6 3 · 일꾼 1 · 로그인 없이 /api/audio-studio/quote 401 · ENV 두 줄 있음 · push 관문 단위 15,882건 · 남은 = 화면(음원 한 번 · 상품 CF 초안 한 편 · 로고 방향 · 템플릿 DM 편집 칸) · 앞 단계 기록 · ① 소리 확인 1228 17:28(.62 · 운영 열쇠 그대로 · lyria-4 · gemini-3.8-flash-tts) = 목소리 200 6.5초 wav 9.4초 · 노래 200 22.6초 mp3 45.1초 → 노트북에서 실제 makeTake 통과(15초 판 = 31.0초부터 · 마지막 박 13.1초) · 듣기 판단 = Harold 대기 · ② 예시 소리 만들기 1228 22:21(.62) = MADE 28 · FAIL 0 · FILES 28 / 28(음악 24 · 나레이션 4 · ~/audio-examples) · 노트북 Downloads/audio-examples 로 받음(28 · 끊김 0) · 받아쓰기 대조 = 「결온」이 노래마다 「결혼」으로 들림(소리가 같음) · 고르는 화면 = 같은 폴더 「듣고 고르기.html」 · ③ 네 카드(song-open · song-sale · voice-product · voice-store) 브랜드 「소요」로 바꿔 다시 만들기 1228 23:22(Harold 승인 · 약 900원) = MADE 8 · FAIL 0 · 8 / 8(~/audio-examples-soyo) → 노트북 Downloads/audio-examples 에 바꿔 넣음(결온 판 = 「이전 결온」 폴더) · 받아쓰기 = 「소요」 여덟 모두 들림 · song-sale 1 · 3번은 가운데를 못 받아씀 · ④ 1229 12:47 넣음 = 노래 2 · 1 · 2 · 2 · 배경 1 · 1 · 3 · 2 · 나레이션 넷(받아쓰기 · 앞뒤 빈 소리로 고름 · Harold 가 들어 보고 바꿀 수 있음 = import 스크립트 다시 + 프론트 빌드) · 「예시 열둘 모두 소리가 있음」 · ⑤ 1229 Harold 「전부다 한줄카페 한줄웨어 한줄뷰티 한줄의원」 = 예시 소리 16개 다시 만들기 명령 드림(첫 실행 = 명령에 부품 위치가 빠져 멈춤 · 비용 0 · 13:33 다시 드림) → 16 / 16 받아 넣음(노래 2 · 1 · 2 · 1 · 나레이션 넷 · 받아쓰기 = 글대로) · ⑥ 1229 이용 약관 확인(설계서 §15) = MP3 는 받은 그대로 내려 줌 · ⑦ 1230 09:56 단위 전체 15,882건 · 10:01 실 PG 158파일 1,499건 통과(도장 171) · 모의 서버 화면 = 예시 열둘 실제 소리 12 / 12 · 폭 320 ~ 1920 아홉 단 108 · 흐름 셋 55 통과 · C222-H1 과 한 번에 올림(Harold 1230 「그거 니가 같이 커밋하고 배포한다고 전달해」)

### C213-H1 · 한줄로 배포(영상 스튜디오 원본 받기 60 → 200MB + 만드는 중에 영영 머물지 않게 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C213
- 단계: 한줄로 배포(백엔드만 · 재시작 = 고객 화면 10 ~ 15초 끊김 · 업무 시간이면 Harold 지시로)
- 선행: Codex approve · tsc 0 · 단위 전체 · 실 PG 전체 · 커밋(경로 지정) · push
- 의미 바꿈: 예(원본이 60MB 를 넘는 영상도 받음 · 엔진이 40분 넘게 안 끝나거나 걸음이 30분 넘게 계속 실패하면 차감 없이 「못 만듦」 / 정상 흐름 · 크레딧 · 저장본 크기 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep '200 \* 1024'(utils/video-cf-tools.js 1) · 'CF_RETRY_GIVE_UP'(utils/video-cf-jobs.js 1 이상) · 재시작 뒤 에러 로그 새 종류 0 · 살아 있는 일(ended_at IS NULL) 40분 넘은 것 0
- 되돌리기: 옛 dist
- 결과: 1228 13:45 끝(Harold 서버 출력) · 커밋 6b114f77(5파일 · 경로 지정) · push 앞 시험 통과 · 백엔드 build:safe 13:42 [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · loading 0 → reload 13:45:14 online · unstable 0 · /health 200 · 로그인 없이 /api/video-cf = 401 · dist 200MB 1 · CF_RETRY_GIVE_UP 3 · CF_ENGINE_TIMEOUT 1 · 재시작 뒤 새 오류 0(15초 시점) · 아침 초안 f3778177 = 살리는 명령으로 saved(66.5분 · 50크레딧) · 09:55 초안 8751e66d = 새 판이 이어받아 13:46 saved(231.0분 · 50크레딧 · 5.7MB) · 13:50 재확인 = 살아 있는 일 0 · 새 오류 0 · 남은 0

### C212-H1 · 한줄로 배포(영상 스튜디오 고객 상품 로고 그대로 · 초안 시간 실제 값 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C212
- 단계: 한줄로 배포(1228 실사 앞 · Harold 지시)
- 선행: Codex approve · tsc 0 · 0 · 단위 전체 · 실 PG(영상 둘) · 커밋(경로 지정) · push
- 의미 바꿈: 예(상품이 있는 영상 = 상품의 로고 · 라벨이 사진 그대로 나오고 검사에서 탈락하지 않음 · 화면 시간 = 실제 걸린 시간 / 상품 없는 영상의 글 · 자막 · 간판 · 다른 로고 탈락 · 크레딧 · 발송 · 과금 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'cfForbid'(utils/video-cf.js 1 이상) · 'CF_FRAME_OWN_LINE'(utils/video-cf-tools.js 1 이상) · 'cfDraftMinutes'(routes/video-cf.js 1 이상) · 재시작 뒤 에러 로그 새 종류 0 · 화면 = 빈폴 셔츠 시안 1편(로고가 보이고 검사 통과)
- 결과: 1228 09:00 끝(Harold 서버 출력) · 커밋 3696bfd3(17파일 · 경로 지정) · push 앞 시험 통과 · 백엔드 build:safe 08:57 [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 build:safe 08:59(lazy 청크 66 실존) · loading 0 → reload 09:00:17 online · unstable 0 · /health 200 · 로그인 없이 /api/video-cf = 401 · dist cfForbid 6 · CF_FRAME_OWN_LINE 1 · cfDraftMinutes 1 · 재시작 뒤 새 오류 0 · 남은 = 새 시안으로 로고 확인
- 되돌리기: 옛 dist

### C211-H1 · 한줄로 배포(영상 스튜디오 상품 사진 읽기 고침 · 한 명 영상 올리는 즉시 확인 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C211
- 단계: 한줄로 배포(1228 업무 시간 앞 · 1228 실사)
- 선행: Codex approve · tsc 0 · 0 · 단위 전체 · 실 PG 전체 · 커밋(경로 지정) · push
- 의미 바꿈: 예(상품 사진 설명이 길거나 숫자가 섞여도 사진을 받음 · 한 명 영상은 사진을 올리는 즉시 쓸 수 있는지 알림 / 얼굴 · 노출 · 미성년 차단 · 크레딧 · 발송 · 과금 = 변화 0)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'readingNow'(utils/video-cf-photo.js 1 이상) · 'cfAiPhoto'(utils/video-cf-jobs.js 1 이상) · 재시작 뒤 에러 로그 새 종류 0 · 화면 = 막혔던 셔츠 사진을 다시 올려 사진 칸에 막는 말이 없고 시안 1편(50 크레딧)
- 결과: 1228 07:57 끝(Harold 서버 출력 · 업무 시간 앞) · 커밋 5f06da0b(7파일 · 경로 지정) · push 앞 시험 통과 · 서버 pull 07:54 f0cb3b33..5f06da0b · 백엔드 build:safe 07:55 [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 build:safe 07:57(lazy 청크 66 실존) · loading 0 → reload 07:57:17 online · unstable 0 · /health 200 · 로그인 없이 /api/video-cf = 401 · dist readingNow 4 · cfAiPhoto 2 · 재시작 뒤(38초) 오류 기록 새 줄 0 · 남은 = 막혔던 셔츠 사진으로 화면 확인 · 시안 1편(50 크레딧)
- 되돌리기: 옛 dist

### C202-H2 · 한줄로 배포(스팸 문안 고치기 = 실제로 나갈 글 그대로 찾기 · 유료 카드 + 무료 체험에만 · 백엔드 + 프론트 · DDL 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 6R approve(1226) · tsc 0 · 0 · 단위 전체 948파일 15,738건 · 실 PG 전체 154파일 1,428건 통과 · 커밋(scratch/c202-fix/paths.txt 의 파일만) · push
- 의미 바꿈: 예(회사 스위치를 켠 인비토만 = 대행발송 · 유료 검사 창에서 「도착하는 글 찾기」가 사라짐 · 카드 새 시작에 요금제 문 / 모든 회사 = 무료 체험 3회를 다 쓴 안내에 「요금제 알아보기」 단추 / 대행 다듬기 · 직접발송 · 과금 = 변화 0)
- ENV: SPAM_FIX_TRIAL = 넣지 않는다(기본 꺼짐 · 체험은 카드로 같은 글 실측이 성공한 뒤 Harold 결정으로 켠다)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 → pm2 reload targetup-backend
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'fixOpenFor'(utils/spam-diag-gate.js 1 이상) · 'FIX_MAX_CHECKS'(utils/spam-fix/fix-plan.js 1 이상) · 'closeAgencyFix'(utils 0) · 도는 고치기 일감 0(status <> 'done') · 재시작 뒤 에러 로그 새 줄 0
- 결과: 1226 19:48 끝(Harold 서버 출력) · 커밋 1c8aef18(38파일 · 경로 지정) · push 앞 시험 통과 · 서버 pull 94cc4ff2..1c8aef18 · 백엔드 build:safe 19:40 [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 build:safe(lazy 청크 66 실존) · loading 0 → reload 19:48:00 online · unstable 0 · /health 200 · 로그인 없이 /api/spam-fix/runs = 401 · dist gate 3 · checks 3 · vars 1 · closeAgencyFix 0 · SPAM_FIX_TRIAL 이름 0(체험 꺼짐) · 도는 고치기 일감 0 · 재시작 뒤 오류 기록 = 새 종류 0(팝폰 CORS blocked 3 = B-1226-1 · demo-data 안내) · 남은 = 실측 C202-S2
- 되돌리기: 옛 dist

### C202-S2 · 실측 1건(배포 뒤 · 인비토 계정 · AI 오퍼레이터 「스팸 문안 고치기」)
- 카드: C202
- 단계: 화면 실행(인비토 계정)
- 선행: C202-H2 결과
- 기대: 1224 에 KT 가 막은 단문(랜드로바 진주점 · 90바이트) 그대로 넣고 [고치기]
- 확인: spam_filter_tests 의 그 일감 줄(variant_id FIX1 ~)이 모두 단문이고 번호표가 없다 · 끝 = 찾음(3사 도착) 또는 근거 없는 「막는 부분」 없이 끝남 · 차감 0
- 결과: 1226 20:01 · 못 찾음(Harold 화면 + 서버 출력 · 테스트계정 · 발신 1800-8125 = 1224 와 같음) · 시험 조건 통과 = FIX1 원문 90바이트 단문 KT 막힘 · FIX2 「금강상품권 가능」 뺀 글 74바이트 단문 3사 도착 · 번호표 0 · 「막는 부분」 근거 있음 · 바꾼 글 시험 0통 = 바꿀 말 후보가 두 번 다 0(ai_call_log 두 번 · 뜻 확인 호출 0 = 모두 글자 검사 탈락) · 같은 물음 3번 재현(운영 AI · 문자 0 · 기록 0) = 후보 18개 중 16개가 16 ~ 23바이트(허용 15) · 나머지 둘은 「금강」이 빠져 뜻 확인 탈락(맞는 판정) · 「금강상품권 사용 · 이용 · OK」는 글자 검사 · 뜻 확인을 모두 지나는데 AI 가 한 번도 안 냄 · 두 번째 물음은 첫 물음과 같은 글자(떨어진 까닭을 안 알림) · KT 가 「금강상품권 사용」을 받는지는 미검증

### C202-H3 · 한줄로 배포(스팸 문안 고치기 = 바꿀 말 고침 + 어떤 문구든 찾기 · 백엔드 + 프론트 · DDL 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 바꿀 말 4R approve · 넓게 고치기 4R approve(1226 밤) · 단위 · 실 PG 전체 시험 · 서버에서 문자 없이 먼저 봄(합격)
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드만 = 바꿀 말을 더 많이 · 못 찾았을 때 뺀 글을 보여 줌 · 말 하나로 안 풀리면 글 전체를 고쳐 써 봄(확인 상한 20 → 28) / 직접발송 · 일반 검사 · 대행 = 변화 0)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'ANSWER_TOKENS'(utils/spam-fix/fix-words.js 1 이상) · 'FIX_WIDE_AT'(utils/spam-fix/fix-plan.js 1 이상) · 'WIDE_RULE'(utils/spam-fix/fix-words.js 1 이상) · 도는 고치기 일감 0 · 재시작 뒤 새 오류 0
- 결과: 1226 22:55 끝(Harold 서버 출력) · 커밋 28db63f0(15파일 · 경로 지정) · push 앞 시험 15,785건 통과 · 서버 pull 1c8aef18..28db63f0 · 백엔드 build:safe 22:51 [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 build:safe(lazy 청크 66 실존) · loading 0 · 도는 고치기 0 → reload 22:55:55 online · unstable 0 · /health 200 · 로그인 없이 /api/spam-fix/runs = 401 · dist FIX_WIDE_AT 2 · WIDE_RULE 2 · ANSWER_TOKENS 2 · SPAM_FIX_TRIAL 이름 0(체험 꺼짐) · 재시작 뒤 18초 동안의 오류 = CORS poppon · demo-data 만(전부터 있던 것)
- 되돌리기: 옛 dist

### C202-H4 · 한줄로 배포(스팸 문안 고치기 = 찾는 동안 막힌 통신사에만 + 글 전체 고쳐 쓰기 · 읽고 거르기 · 백엔드 + 프론트 · DDL 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 막힌 통신사 7라운드 approve(지적 0 · 1227) · 단위 · 실 PG 전체 시험
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드만 = 원문과 마지막 확인만 세 통신사 · 나머지 시험 문자는 막힌 통신사에만 · 넓게 고칠 때 글을 통째로 쓰고 읽어 거름 · 기한 90분 · 시험 문자 수 표시 / 직접발송 · 일반 검사 · 대행 = 변화 0)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서 · 백엔드 → 프론트 빌드 → 재시작
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'seenKey'(utils/spam-fix/fix-plan.js 1 이상) · 'onlyCarriers'(utils/spam-fix/fix-run.js · utils/spam-test-queue.js 1 이상) · 'fixWide'(utils/spam-fix/fix-words.js 1 이상) · 재시작 앞 도는 고치기 일감 0 · 재시작 뒤 새 오류 0
- 결과: ★ 끝 1227 01:21(커밋 696bbde9 + 3bda939f · 앞 커밋의 파일 목록에서 fix-words.ts 가 빠져 push 전에 한 커밋 더) · 서버 HEAD 3bda939f · [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 게이트 66 통과 · 재시작 앞 loading=0 fixing=0 · seen=3 only=1/4 wide=2 minutes=1 trial_env=0 · health 200 · 비로그인 401 · online · unstable 0 · 재시작 뒤 3분 37초의 오류 줄 = demo-data 2(시연 계정 안내) · Woo Sync 웹훅 점검 실패 1(고객 몰 서버에 연결 안 됨 · 이번 변경과 다른 자리)
- 되돌리기: 옛 dist

### C202-H5 · 한줄로 배포(스팸 문안 고치기 = 단축 URL 먼저 · 상호 나중 · 막히면 다시 쓰기 · 까닭 안내 · 백엔드 + 프론트 · DDL 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 4라운드 approve(지적 0 · 1227) · 단위 · 실 PG 전체 시험
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드만 = 단축 URL 이 든 글은 고객이 고르면 한줄로 주소로 먼저 바꿔 봄 · 막힌 말이 통째로 든 후보를 버림 · 찾은 글에서 나온 바꿈만 기억 · 고쳐 쓴 판이 다 막히면 한 번 더 / 직접발송 · 일반 검사 · 대행 = 변화 0)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서 · 백엔드 → 프론트 빌드 → 재시작
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 'linkFirst'(utils/spam-fix/fix-plan.js 1 이상) · 'settleUrls'(utils/spam-fix/fix-run.js 1 이상) · 'WIDE_AGAIN'(utils/spam-fix/fix-words.js 1 이상) · 'shortHosts'(routes/spam-fix.js 1 이상) · 재시작 앞 도는 고치기 일감 0 · 재시작 뒤 새 오류 0
- 결과: ★ 끝 1227 08:40(커밋 4b0746ec · 14파일) · 서버 HEAD 4b0746ec · [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 게이트 66 통과 · 재시작 앞 loading=0 fixing=0 · link=6 settle=3 again=2 hosts=1 trial_env=0 · health 200 · 비로그인 401 · online · unstable 0 · 재시작 뒤 15초의 오류 줄 = CORS blocked https://hlj.kr 8(이번 변경과 다른 자리 · BUGS B-1226-1 에 함께 적음) · demo-data 2 · Woo Sync 1
- 되돌리기: 옛 dist

### C202-H6 · 한줄로 배포(스팸 문안 고치기 = 글 전체 새로 쓰기 · 글 하나 최대 10통 · 긴 문자 제목 필수 · 백엔드 + 프론트 · DDL 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 3라운드 approve(지적 0 · 1227) · 단위 · 실 PG 전체 시험 · 서버 미리 보기(문자 0 · 금강제화 · 렌즈007 · 랜드로바)
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드만 = 막는 말 찾기를 없애고 새로 쓴 글을 보낸다 · 진행 중이던 옛 일감은 첫 주기에 멈춤으로 닫힌다 / 직접발송 · 일반 검사 · 대행 = 변화 0)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서 · 백엔드 → 프론트 빌드 → 재시작
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist 에 utils/spam-fix/fix-whole.js 있음 · fix-words.js 없음 · grep 'FIX_MAX_SENT'(utils/spam-fix/fix-plan.js 1 이상) · 재시작 앞 도는 고치기 일감 0 · 재시작 뒤 새 오류 0
- 결과: ★ 배포 끝 1227 12:50(9ba43f9d) = 백엔드([verify-dist] 1,011개 · 두 판 4,044개 일치) · 프론트 빌드 · 재시작(loading 0 · fixing 0) · 확인 12:52 = online · unstable 0 · max 5 · whole 1 · phone 3 · words 0(옛 파일 없음) · trial_env 0 · health 200 · nologin 401 · 새 종류 오류 0 · 배포 전 서버 미리 보기 1227(문자 0 · 고친 쓰기 규칙) = 금강제화 장문 3판 · 렌즈007 단문 5판 · 랜드로바 단문 3판(앞서 금강제화 · 랜드로바는 0판) · 날짜 · 금액 · 할인율 · 조건 · 문의처 · 주소 원문 그대로 · 31 ~ 56초 · 단문은 90바이트가 꽉 차 「금강상품권 가능」이 「사용 · 결제 · 이용」으로 짧아짐.
- 되돌리기: 옛 dist(새 꼴의 진행 중 일감은 그만하기로 먼저 닫는다)

### C202-H7 · 한줄로 배포(스팸 문안 고치기 = 단문의 할인율 · 금액 · 쿠폰은 원문 표기 그대로 · 백엔드만 · DDL 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 5라운드 approve(지적 0 · 1227) · 스팸 관련 단위 83파일 1,677 · 실 PG 26 · 단위 전체 15,742(함께 돌릴 때 시간 초과 · 연결 끊김 3 = 따로 돌려 통과) · 서버 미리 보기 3차(문자 0 · 다섯 업종)
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드 · 단문만 / 장문 · 직접발송 · 일반 검사 · 대행 = 변화 0)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서 · 백엔드 빌드 → 재시작(프론트 변경 0)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · grep 'readRules'(dist/utils/spam-fix/fix-whole.js 1 이상) · 재시작 앞 도는 고치기 일감 0 · 재시작 뒤 새 오류 0
- 결과: ★ 배포 끝 1227 17:10(7e48b60a) = 백엔드([verify-dist] 1,011개 · 두 판 4,044개 일치) · 재시작(loading 0 · fixing 0) · 확인 17:11 = online · unstable 0 · rules 2 · keep 1 · old 0(옛 규칙 없음) · trial_env 0 · health 200 · nologin 401 · 새 종류 오류 0
- 되돌리기: 옛 dist

### C202-H8 · 한줄로 배포(스팸 문안 고치기 = 도착한 글을 바탕으로 쓰기 · 한 통씩 · 글 하나 최대 8통 · 백엔드 + 프론트 · DDL 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 5라운드 approve(지적 4 · 2 · 2 · 1 · 0 · 모두 고침 · gpt-6.3-astra high · 하위 0) · backend · frontend tsc 0 · 백엔드 전체 15,771건 · 실 PG 154파일 1,437건 통과(그 뒤 바꾼 것 = fix-whole.ts 이름 가림 · 마지막 판 = 1,436 + c133-split 1건 헛실패 = 시험 그릇의 시계(LESSONS_BACKEND) · 세 번 다시 돌려 두 번 통과) · 상태 꼴 v 3(배포 때 돌던 v 2 일감은 첫 주기에 「멈춤」 → 재시작 앞 도는 일감 0 확인)
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드만 / 직접발송 · 일반 검사 · 대행 · 청구 = 변화 0)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서 · 백엔드 빌드 → 프론트 빌드 → 재시작
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · grep 'pastTexts'(dist/utils/spam-fix/fix-run.js 1 이상) · 'FIX_MAX_SENT = 8'(dist/utils/spam-fix/fix-plan.js) · 재시작 앞 도는 고치기 일감 0 · 재시작 뒤 새 오류 0
- 결과: 배포 끝 1227 21:45(f0cb3b33) · [verify-dist] 통과(1011 · 4044) · 재시작 앞 loading 0 · fixing 0 · past 2 · max 1 · v 1 · name 2 · trial_env 0 · health 200 · nologin 401 · online · unstable 0 · 이 기능의 새 오류 0 · 재시작 횟수 8 → 10 = 재시작 명령이 21:13:42 와 21:45:50 두 번(pm2.log = 둘 다 명령에 따른 정지 · code 0 · 비정상 종료 0) → 새 코드는 21:13 부터 · 톤28 의 도착한 글(1227 09:47 · 3사 통과) = 테스트계정 기록 · 그 글이 글자 검사를 지나 첫 글이 되는 것은 로컬에서 확인(실제 읽기 AI 의 답은 미검증)
- 실측 1: 1227 자정 앞 · 테스트계정 · 톤28(앞서 새 글 10개가 모두 KT 에서 막힌 글) = 찾음 58초 · 문자 3통(KT 1 + LG U+ · SKT 확인 2 · 원문은 오늘 막힌 기록으로 안 보냄) · 첫 글 = 같은 내용으로 1227 09:47 에 도착했던 글 · 제목은 막힌 원문의 제목 그대로인데도 3사 도착. 잰 것 = 다섯 가지의 ①(같은 내용의 도착한 글이 있을 때) · 아직 안 잰 것 = ②(없을 때 도착한 글을 본으로 새로 쓰기)
- 실측 2: 1228 · 테스트계정 · 폴라초이스 블프(도착한 같은 내용 없음 · 원문 KT 막힘을 그 자리에서 다시 확인) = 찾음 122초 · 문자 6통(원문 확인 3 + KT 1 + LG U+ · SKT 확인 2) · 새로 쓴 첫 글이 바로 도착 · 할인율 · 증정 조건 · 상품 · 주소 둘(hlj.kr 로 바꿈) 원문과 같음 = 다섯 가지의 ② 첫 기록. 아직 안 잰 것 = LG U+ · SKT 가 막은 글
- 실측 3: 1228 · 금강제화 정기세일 장문(앞서 LG U+ 가 막던 글) = 그대로 도착(as_is) · 15초 · 문자 3통 · 원문이 지금은 3사 모두 통과라 LG U+ 막힘은 이 글로 잴 수 없었다 · 같은 번호의 오늘 횟수 5(하루 한도 다 씀 · 폴라초이스 때 1 → 사이에 세 번 더 돎 = 실측 4)
- 실측 4(1228 하루 전체 조회 · 5번 · 문자 25통): KT 가 막은 4번 모두 첫 글에서 찾음 = 07:15 폴라초이스(새로 씀 · 6통 · 122초) · 09:41 톤28(도착했던 글 · 6통 · 126초) · 13:44 인비토 폴라초이스 다른 판(11-24 KT 막힘 글과 같은 글 · 7통 · 172초 · 새로 쓴 글인지 도착했던 글인지는 미확인) · 14:16 같은 글 다시(13:44 에 찾은 글 그대로 · 3통 · 124초) / 19:40 금강제화 = 원문 그대로 도착(3통). 못 찾음 0 · 약속(할인율 · 증정 조건 · 주소) 그대로
- 되돌리기: 옛 dist

### C202-H9 · 한줄로 배포(스팸 문안 고치기 = 찾았을 때만 3크레딧 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 3라운드 approve(지적 2 · 2 · 0 · 모두 고침 · gpt-6.3-astra high · 하위 0) · backend · frontend tsc 0 · 백엔드 전체 단위 15,839건 · 실 PG 전체 156파일 1,466건 통과 · 커밋(Harold · 경로 = scratch/c202-fix/paths8.txt · 다른 세션(C214)의 미커밋 줄과 한 파일인 다섯 = 이 카드 줄만 scratch/c202-fix/partial8.patch 를 git apply --cached · 문안 = scratch/c202-fix/commit8.txt) · C215(a2a08532)의 push 와 배포가 먼저
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드 = 찾으면 3크레딧 · 옛 화면을 켜 둔 채 누르면 새로 고침 안내 / 다른 회사 · 무료 체험 · 직접발송 · 일반 검사 · 대행 · 문자 요금 = 변화 0 · 요금 화면의 「작업당 크레딧」에 한 줄 늘어남 = 모든 회사에 보임)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서 · 백엔드 빌드 → 프론트 빌드 → 재시작(도는 고치기 0 확인)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · grep 'chargeFound'(dist/utils/spam-fix/fix-run.js 1 이상) · "'spam-fix': 3"(dist/utils/ai-credit-calc.js 1) · '/runs/:id/open'(dist/routes/spam-fix.js 1) · 재시작 뒤 새 오류 0 → 실측 = C202-S4
- 결과: 배포 끝 1228 22:15(8ecdfa42 · C202-H9 와 C215-H1 을 한 번에) · [verify-dist] 통과(.js 1011 · 두 판 4044 일치) · 프론트 47.5초 · lazy 66건 · 재시작 앞 loading 0 · fixing 0 → reload 22:15:27 online · unstable 0 · health 200 · charge 2 · fee 1 · open 1 · trial_env 0 · 로그인 없이 /api/spam-fix/runs = 401 · 이 기능의 새 오류 0(46초 시점 · 그때 찍힌 「전체 크레딧 사용 이력 조회 실패」 8건 = 이번 변경과 무관 · B-1228-1) · 커밋한 코드 속 C214 줄 0
- 되돌리기: 옛 dist(보관한 결과가 있으면 옛 코드는 「끝」으로만 보인다 · 돈은 걷히지 않은 상태)

### C202-H10 · 한줄로 배포(스팸 문안 고치기 = 고친 글의 분량 · 모양 · 뜻 지키기 · 백엔드만 · DDL 0 · ENV 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 5라운드 approve(지적 3 · 1 · 1 · 0 · 0 · 모두 고침 · gpt-6.3-astra high · 하위 0) · backend tsc 0 · 실 PG 이 기능 37건 · 단위 전체 963파일 16,012건(실패 0) · 서버 미리 보기 2차 합격(문자 0) · 커밋(Harold · 경로 = scratch/c202-fix/paths9.txt · 문안 = scratch/c202-fix/commit9.txt)
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드 = 내용이 빠지거나 모양이 무너진 글로는 「찾았어요」가 되지 않는다 → 못 찾음이 늘 수 있음 · 못 찾으면 크레딧 0 / 다른 회사 · 직접발송 · 일반 검사 · 대행 · 청구 = 변화 0)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서 · 백엔드 빌드 → 재시작(프론트 변경 0 · 도는 고치기 0 · 도는 영상 0 확인 · 서버 명령은 C106-S1 인앱 그림 결과가 나온 뒤)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · grep 'shapeLost'(dist/utils/spam-fix/fix-whole.js 2 이상) · 'titleOf'(같은 파일 3 이상) · 재시작 뒤 새 오류 0
- 결과: 배포 끝 1231 02:06:17 재시작 · HEAD ce29af5a(되돌리기 기준 3921e878) · [verify-dist] 1,024개 통과 · 재시작 직전 문자 · 고치기 · 영상 모두 0 · shapeLost 2 · titleOf 3 · 지어 쓰는 말 1 · health 200 · online · unstable 0 · 재시작 뒤 41초 동안 새 오류 0
- 되돌리기: 옛 dist

### C202-H11 · 한줄로 배포(스팸 문안 고치기 = 마지막 한 번은 짧게 줄인 글 + 짧아졌다고 먼저 알리기 + 동시에 쓰기 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C202
- 단계: 한줄로 배포(업무 시간 밖)
- 선행: Codex 6라운드 approve(지적 4 · 1 · 0 · 0 · 0 · 0 · 모두 고침 · gpt-6.3-astra high · 하위 0) · backend · frontend tsc 0 · 실 PG 전체 161파일 1,536건 · 단위 전체 964파일 16,035건(1231 04:03 · C225 세션이 돌림 · 작업 폴더에 C225 미커밋 변경이 함께 있었음) · 서버 미리 보기 2차(문자 0) = 모양을 지킨 글 여섯 번 모두 · 커밋(Harold · 경로 = scratch/c202-fix/paths10.txt · 문안 = scratch/c202-fix/commit10.txt)
- 의미 바꿈: 예(회사 스위치 켠 인비토 · 테스트계정의 카드 = 두 글이 막히면 마지막 한 번은 짧게 줄인 글 · 그 글로 찾으면 바로 걷지 않고 「글자 수가 줄었어요 · 빠진 내용」을 보인 뒤 고객이 열 때 3크레딧 / 단문 · 다른 회사 · 직접발송 · 일반 검사 · 대행 · 청구 = 변화 0)
- ENV: 없음(SPAM_FIX_TRIAL 그대로 꺼 둠)
- 기대: OPS §2-2 순서 · 백엔드 빌드 → 프론트 빌드 → 재시작(도는 고치기 0 · 도는 영상 0 확인)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · grep 'KEEP_STYLES'(dist/utils/spam-fix/fix-whole.js 2 이상) · 'TOO_LONG'(같은 파일 3) · 'cutFrom'(dist/utils/spam-fix/fix-plan.js 1 이상) · 재시작 뒤 새 오류 0 → 실측 = C202-S6
- 결과: 배포 끝 1231 05:13:36 재시작(f6723e48 · C202-H11 과 C225-H1 을 한 번에 · Harold 「함께배포하는게 낫지않냐?」) · push 앞 단위 전체 통과 · [verify-dist] 통과(.js 1024 · 두 판 4097 일치) · 프론트 47.4초 · lazy 67건 · 재시작 앞 loading 0 · fixing 0 · video 0 · online · unstable 0 · health 200 · 재시작 6분 뒤까지 새 오류 0줄(시험 자료 안내 1줄뿐) · KEEP_STYLES 2 · TOO_LONG 3 · cutFrom 3 · 남은 = C202-S6
- 되돌리기: 옛 dist(짧은 글로 찾아 보관한 결과가 있으면 옛 화면은 「열기」로 그대로 연다 · 돈은 걷히지 않은 상태)

### C202-S6 · 실측(배포 뒤 · 우리 번호 · 우리 시험폰만 · 최대 16통)
- 카드: C202
- 단계: 화면 실행(스위치 켠 계정)
- 선행: C202-H11 결과
- 기대: ① 톤28 = 모양을 지킨 글 둘이 막히면 마지막에 216자 글을 보냄 → 3사 도착 → 「줄었어요 · 빠진 내용」이 먼저 보이고 열기 전 크레딧 0 ② 폴라초이스 = 찾음 · S5 의 178초보다 짧음
- 확인: 끝 · 문자 수 · 걸린 시간(첫 글까지) · 문안 · 원장 줄(열기 앞 0 · 연 뒤 3 = C202-S4 ① 을 함께 닫음)
- 결과: ① 톤28 1231 05:15(Harold 서버 출력) = 찾음 · 111초(S5 335초 · 첫 글까지 57초 ← 237초) · 새 글 2개 = #0 433자 KT 27초 동안 도착 보고 없음 → #1 388자 KT 도착(폰 92초) → LG U+ · SKT 도착 · 문자 4통(원문은 02:12 에 막힌 답을 다시 씀) · 모양을 지킨 글로 찾아 짧은 글 순서까지 가지 않음 = **짧은 글 화면(줄었어요 · 빠진 내용 · 열 때 차감)은 운영에서 아직 못 봄** · 빠진 내용 0 · 「바를거리」 그대로 = 문안 합격 · 원장 05:17:22 deduct 3(16,255 → 16,252). ② 폴라초이스 1231 05:24 = 찾음 · 89초(S5 178초 · 첫 글까지 72초 ← 157초) · 새로 쓴 첫 글 334자가 KT 도착(폰 77초) → LG U+ · SKT 도착 · 문자 3통 · ■ 다섯 줄 · 소제목 · 빈 줄 그대로 = 문안 합격 · 크레딧 0(오늘 02:29 에 낸 같은 글). **실측 끝 = 두 글 모두 찾음 · 합 7통** · 다른 회사에 여는 일은 Harold 결정
- 되돌리기: 해당 없음(시험 문자 · 우리 회사 크레딧만)

### C202-S5 · 실측(배포 뒤 · 우리 번호 · 우리 시험폰만 · 최대 24통)
- 카드: C202
- 단계: 화면 실행(스위치 켠 계정)
- 선행: C202-H10 결과
- 기대: 톤28 · 폴라초이스 · 금강 단문을 하나씩 = 찾은 글이 원문의 분량 · 항목 · 뜻을 지키고 3사 도착
- 확인: 글마다 = 끝 · 문자 수 · 걸린 시간 · 문안 합격(그대로 보낼 만함 · 톤28 은 「바를거리」가 그대로인가). 같은 까닭으로 두 글이 잇달아 불합격이면 멈추고 까닭부터
- 결과: 끝(1231 새벽) · 셋 중 둘 찾음 · 합 19통 · ① 톤28 1231 02:12 = 못 찾음 · 6통(원문 3 · 새 글 3 모두 KT 막힘) · 크레딧 0 · 335초(첫 글을 보내기까지 237초 = 거의 글쓰기) · 새 글 406 · 372 · 426자 모두 「바를거리」 그대로 · 셋째 글은 도착했던 짧은 글과 첫 줄이 똑같은데도 막힘. 까닭 = 1227 · 1228 에 세 통신사에 도착했던 톤28 글(213자)을 이번 규칙(원문의 70% 미만은 버림)이 버렸고, 원문 분량으로 새로 쓴 글은 지금까지 KT 에 14개(1226 ~ 1231) 보내 1개만 도착(1226 밤 · 문안 불합격). ② 폴라초이스 02:26 = 찾음 · 178초(첫 글까지 157초) · 새로 쓴 첫 글이 KT 도착 → 3사 도착 · 6통 · 3크레딧(화면) · ■ 다섯 줄 · 소제목 · 주소 둘 · 빈 줄 그대로 · 조건과 할인율 그대로 = 문안 합격. ③ 금강 단문 = 찾음 · 7통(새 글 둘째에서) · 3사 도착 · 3크레딧 · 「금강상품권 가능」 → 「금강상품권도 OK」 = 문안 합격. 남은 것 = 톤28 처럼 모양을 지키면 계속 막히는 글 · 글 쓰는 시간 → 설계서 §26(승인 대기)
- 되돌리기: 해당 없음(시험 문자만)

### C202-S4 · 실측(배포 뒤 · 유료 차감 · 우리 번호 · 우리 시험폰만)
- 카드: C202
- 단계: 화면 실행(스위치 켠 계정 · 크레딧이 있는 회사)
- 선행: C202-H9 결과
- 기대: ① KT 가 막는 글 하나 = 찾음 → 원장 ai_credit_transactions 에 source spam-fix · 3 한 줄 · 잔액 3 줄어듦 · 화면 「3크레딧을 썼어요」 ② 같은 글 바로 다시 = 원장 줄 그대로 · 잔액 그대로 · 화면 「크레딧은 들지 않았어요」 ③ 그대로 도착하는 글 = 0
- 확인: 원장 줄 · 잔액 앞뒤 · 그 일감의 AI 사용량(ai_call_log source spam-fix-words · 입력 · 출력 토큰 합)으로 한 번의 실제 AI 값
- 결과: ① 끝(1231 · Harold 서버 출력) = 찾을 때마다 원장 spam-fix deduct 3 한 줄 · 02:29:48 폴라초이스 · 02:38:38 금강 단문 · 05:17:22 톤28 · 잔액 16,258 → 16,255 → 16,252. ② 끝(1231 05:24 폴라초이스 다시 = 원장 줄 더 없음 · charged 0) ③ 그대로 도착하는 글 = 0 은 시험으로만 확인(운영에서 값을 붙인 뒤 그런 글이 아직 없었다)
- 되돌리기: 해당 없음(시험 문자 · 우리 회사 크레딧만)

### C202-S3 · 실측(배포 뒤 · 우리 번호 · 우리 시험폰만)
- 카드: C202
- 단계: 화면 실행(스위치 켠 계정 · AI 오퍼레이터 「스팸 문안 고치기」)
- 선행: C202-H3 결과
- 기대: ① 랜드로바 진주점 글(90바이트 · 발신 1800-8125 · S2 와 같은 조건) ② 막힌 기록이 있고 업종이 다른 글 여덟을 하나씩
- 확인: 글마다 = 끝(찾음 · 뺀 글 · 번호 쪽 · 못 찾음) · 확인 횟수 · 걸린 시간 · 찾은 글의 3사 도착 기록 · 뜻이 원문과 같은가. 오늘은 막히지 않는 글은 세지 않는다. **이 비율 전에는 「어떤 글이든 찾는다」고 말하지 않는다**
- 결과: ① 1226 22:57 시작 = 화면 「도착하는 글을 찾았어요 · SKT · KT · LG U+에 모두 도착」(Harold 캡처) · 바꾼 곳 1 = 「금강상품권 가능 → 금강상품권 사용」 · 검사 줄(Harold 서버 출력 · 모두 90바이트 이하 단문 · 번호표 0) = FIX1 원문 KT 막힘 → FIX2 그 줄을 뺀 글 도착 → FIX3 「금강상품권 OK」 KT 막힘 → FIX4 「금강상품권 사용」 3사 도착 = **실제 통신사로 고쳐 도착시킨 첫 기록** · 확인 4번 · ② 11월 뒤 막힌 글이 있는 상표 = 여섯뿐(톤28 · A.P.C. · 렌즈007 · 폴라초이스 · 덴프스 · 금강제화) → 그 여섯을 하나씩 · ② 톤28(장문 · KT · 23:06쯤 시작 · 옛 문자 수) 11분 시점 = 58통 · 「모든 혜택에 → 전체 혜택에」로 바꾼 부분은 도착했지만 글 전체는 또 막힘 · 앞 절반 · 뒤 절반이 따로 막힘 · 뼈대는 도착(발신번호 탓 아님) → 끝 = 찾음 · 44.0분 · 확인 24번 · **115통** · FIX18(글 전체를 고친 2판) 3사 도착 · 되돌리기 FIX19 ~ 24 는 KT 가 모두 막음 · **문안은 불합격**(드림 → 드립니다 · SUPERNATURAL → 슈퍼내추럴 · 말투 섞임) → 설계서 §18 · C202-H4 뒤에 같은 글로 다시 · 나머지 다섯도 그 뒤에 · ②-2 톤28 다시(1227 새벽 · C202-H4 코드) = **못 찾음** · 40.1분 · 확인 21번 · 56통(장문 49 · 단문 7 · 판매 단가 약 1,390원) · 글 전체를 고친 네 판을 KT 가 모두 막음 · 뺀 글(FIX21)도 막힘 · 두 밤에 똑같이 보낸 확인 16가지의 KT 판정이 모두 같음(= 이 필터는 같은 글에 같은 답) · 조각은 따로 보내면 도착하고 함께면 막힘 · 어젯밤 도착한 판은 구호 · 맺음말을 바꾼 글이었고 그 두 줄만 되돌려도 막혔다 · 고칠 후보 = 막힌 판을 AI 에 알려 주고 다시 받기(확인 9번 · 50분이 남았는데 네 판에서 끝남) · 함께 있어서 막히는 글에 「막는 부분: 한 줄」이라고 말하는 문구 → 나머지 상표를 잰 뒤 한 번에 설계 · ③ A.P.C.(1227 새벽) = **찾음 · 문안 합격** · 15.0분 · 확인 11번 · 21통(장문 18 · 단문 3 · 약 520원) · 까닭 둘이 따로 막음 = 「20% 할인된 가격으로」 → 「20% 할인가로」 · bit.ly → hlj.kr(다른 글자는 그대로 두고 주소만 바꾼 짝 FIX4 막힘 / FIX10 도착) · 새 주소가 같은 행사 페이지로 열림(302 → bit.ly → apc-korea.com 200) · 고칠 후보 둘 더 = 남의 짧은 주소가 든 글은 시작할 때 한 번 묻고 먼저 바꿔 보기(이 글로 모의 = 확인 11 → 8번 · 21 → 18통) · http 없이 적은 주소(`bit.ly/…` · 렌즈007)는 `canShorten` 이 못 바꿈 → 렌즈007은 그 뒤에 잰다 · ④ 폴라초이스(1227 07:17 시작 · 제목 「폴라초이스 블랙 프라이데이가 시작됩니다.」 넣음 · 도는 중) = 8.6분까지 37통 · 묶음 3번째에서 **둘째 tinyurl 하나만 뺀 글이 KT 도착**인데 엔진은 맺음말 「폴라초이스」를 골라 「폴라초이스입니다」로 바꿨고 그 글(FIX1)은 막힘 → 다시 좁히는 중(실제 답으로 되짚어 확인) · 뿌리 = 여러 곳이 다 풀어 주면 `easyFirst` 가 주소를 뒤로 미룸 → 「남의 짧은 주소 먼저」 후보와 같은 자리 · 고칠 후보 하나 더 = 화면이 ③ → ② 로 되돌아갈 때 까닭을 말하지 않음 → 끝 = Harold 가 [그만하기](세지 않는다 · 같은 글을 C202-H5 뒤에 다시) · 제목을 비우고 넣는다(11-24 원문에 제목 없음) · **⑤ 새 방식(C202-H6 · 9ba43f9d) 첫 글 = 금강제화 단문(1227 14:31 · 12-24 KT 가 막은 글) = 찾음 · 시험 문자 8통 · 화면 「SKT · KT · LG U+에 모두 도착」(Harold 캡처)** = 새 방식 단문 도착 첫 기록 · **걸린 시간 = 112초**(Harold 서버 출력 · 원문 3사 확인 49초 → 새 글 셋을 97초에 한꺼번에 → 1판 KT 도착 102초 → SKT · LG U+ 확인 111초) · 통수 = 원문 3 + 새 글 3 + 나머지 확인 2 · 2판(「최고 30%」 · 「금강상품권 이용」)과 3판(「30%까지」 · 「금강상품권 받습니다」)은 1판이 먼저 도착해 판정 전에 끝남 = 조회 때까지 폰 도착 보고 없음(막힘으로 단정하지 않음) · 도착한 두 글(1226 FIX4 · 이번 1판)은 둘 다 「금강상품권 사용」 · 이 번호 오늘 5번 = 한도 다 씀 · 약속(기간 · 30% · 상품권 · 수신거부)은 그대로 · **문안은 불합격** = 「많게는 30%」 어색(「최대 30%」 를 억지로 바꿈) · 뿌리 = 단문 쓰기 규칙(`fix-whole.ts` WRITE_SHORT)이 「이름, 날짜, 숫자를 뺀 나머지 말은 모두 다른 말로」 라고 시켜 규칙 7(할인율은 원문 표기 그대로 써도 됨)과 부딪힘 · 읽기 단계도 「어색」 으로 보지 않음 · 「최대 30%」 로 되돌려도 87바이트라 길이 탓 아님(같은 글에서 「많게는」 만 「최대」 로 바꾼 글 = 일반 스팸 검사 1227 오후 · 발신 1800-8125 · 3사 통과 · SKT 2.2초 · KT 5.5초 · LG U+ 3.1초 · Harold 캡처 → 「최대」 를 바꿀 필요가 없었다) → 고침 = 원장 C202-H7(렌즈007 도 단문이라 먼저 고치고 잰다) · 1227 17시대 Harold 지시로 1800-8125 의 오늘 횟수 되돌림(끝난 다섯 건의 created_at 을 하루 앞으로 · 글 · 결과 그대로 · 되돌리기 = 하루 뒤로) · **⑥ 렌즈007(C202-H7 코드) = 원문이 세 통신사에 그대로 도착(as_is) · 3통 · 11초 · 새 글 0** → 새 글 규칙은 재지 못함 · 넣은 글은 12-02 에 막힌 글과 꼴이 다름(그때 = 다른 회사 번호 · 장문 · 「무료수신거부 080-566-3330」 / 이번 = 우리 번호 · 「무료거부0805663330」 로 줄인 단문) · 도착한 까닭은 가르지 않았다 → 단문 규칙은 오늘 KT 가 막은 금강제화 단문으로 다시 잰다 · **⑦ 금강제화 단문 다시(C202-H7 코드) = 찾음 · 도착 + 문안 합격 · 78초 · 5통**(원문은 오늘 막힌 기록이 있어 건너뜀 · 새 글 3 + 나머지 확인 2) · 도착한 글 = 「랜드로바 진주점 12/25~31 / 브랜드데이 최대 30% / 금강상품권 결제」 · 새 글 셋 모두 KT 폰에 도착(0판 79초 = 일감이 끝난 뒤의 보고라 판정 칸은 빔) · 셋 다 「최대 30%」 그대로 · 앞선 112초 · 8통에서 줄어듦 · **⑧ 톤28 장문(새 방식 · 단축 URL 바꿈 켬) = 못 찾음 · 248초 · 8통**(새 글 다섯을 KT 가 모두 막음) · 같은 번호로 아침 09:47 에 도착한 글과 견줌(Harold 서버 출력) = ⑴ 광고 말(쿠폰 · 혜택 · VIP · 추가 · 1+1 …) 수 = 도착 9 · 막힘 18 · 15 · 16 · 7 · 20 ⑵ 주소 = 도착 b.link · 막힘 다섯 모두 hlj.kr ⑶ 제목 = 도착한 검사는 제목이 비어 있음 · 막힘 다섯은 「톤28 VIP 쿠폰 안내」 꼴. 7개짜리(NEW 3)는 도착한 글과 문장이 거의 같은데 막힘 → 주소나 제목 몫이 있다(가르지 않음) · 지난 KT 기록 180글(막힘 55)의 같은 날 짝에서 막힌 글의 광고 말 밀도가 더 높은 비율 0.76 · 어젯밤 톤28 52글 = 광고 말 수 0.91 · 한 낱말로 뒤집힘(「혜택에」 더하면 막힘 · 「전체」 더하면 도착) = 특정 문구가 아니라 글 전체의 합 · 기록으로 미리 골라내는 셈(낱말 회귀)은 지난 날 0.72 였으나 오늘 여섯 글의 순서는 못 맞힘 → 쓰지 않는다 · 끝 문장 「발신번호나 글 속 주소 때문일 수 있어요」 는 같은 번호가 아침에 도착해 근거 없음 · **⑨ 톤28 다시(단축 URL 바꿈 끔 = b.link 그대로) = 못 찾음 · 5통**(새 글 다섯 KT 막힘) = 주소가 까닭이 아님 · 이어 서버 기록 대조(Harold 출력 1227 18시대 · 문자 0) = 제목: 본문이 같고 제목만 있거나 없는 20쌍의 KT 답이 모두 같음 · 120일 막힘 = 제목 있음 106/1,202 · 없음 52/676 (⛔ 이 제목 대조는 근거로 쓰지 않는다 · 1227 회의에서 바로잡음 = 화면 수동 검사는 제목을 붙여 보내고도 `spam_filter_tests.subject` 에 저장하지 않는다(routes/spam-filter.ts:195 · 242 · 268) → 「제목 없음」 = 「모름」 · 실제 제목 = 시험 발송 표 title_str · 다시 재기 전) → 제목도 까닭이 아님 · 광고 말 수: 도착 9개 / 막힘에도 9개짜리 둘 → 그것만으로도 갈리지 않음 = **톤28 은 겉으로 보이는 주소 · 제목 · 광고 말 수로 설명되지 않는다**(새 글 11개 가운데 도착 1) · Harold 「뭘 계속 고치고 뭐하고 해서 답이 나와?」 → 세 가지 수정안은 접음 · 긴 글 실측 멈춤
- 되돌리기: 해당 없음(시험 문자만)

### C198-W1 · .62 웹방화벽 스위치 설치(고객은 처음부터 안 막음 · 차단은 안 켜짐 · 앱 빌드 · 재시작 0)
- 카드: C198
- 단계: 서버 설정(root · 업무 시간 밖)
- 선행: 승인됨(1226 Harold 「설치해」) · 단 「한줄로 다른거 배포할거라 그거 배포하고나서 하자」 = 그 배포가 끝난 뒤 · Codex 3R approve · 그릇 시험 54 · 커밋 · push(다른 세션과 따로) · 서버 pull(scripts · 문서만)
- 의미 바꿈: 아니오(응답 · 웹방화벽 기록 변화 0)
- 기대: python3 /home/administrator/targetup-app/scripts/waf-guard.py install(쓰는 법 = OPS §4-4)
- 확인: 「설치 끝 · 차단은 꺼짐(기록만) · 막지 않을 고객 IP N」(N 은 1226 측정 234 이상) · 1분 뒤 waf-guard status 의 목록 갱신 60초 안 · waf-guard probe = 정상
- 결과:
- 되돌리기: /root/backup-waf-<시각>/ 의 사이트 파일 셋을 제자리로 · rm /etc/cron.d/waf-guard · nginx -t · nginx -s reload

### C198-W2 · 12-31 밤 웹방화벽 첫 무리 켜기(Harold 「12-31 그대로」)
- 카드: C198
- 단계: 서버 설정(root · 밤)
- 선행: C198-W1 결과 · 평일 하루 이상 지난 뒤 waf-guard check 3 = 「화면을 연 사람」 줄에 정상 요청 0
- 의미 바꿈: 예(세 사이트의 로그인 · 관리 API · 화면 주소에서 처음 보는 사람의 공격 꼴 요청 = 403 · 고객 · 우리 IP = 변화 0)
- 기대: waf-guard on
- 확인: 「차단 켜짐」 · waf-guard probe = 정상 · 화면 로그인 · 수정 · 삭제 한 번씩
- 결과:
- 되돌리기: waf-guard off

## §2 덤프 뒤 적용분
> 다음 재덤프 때 각 설계서(2026-10-27-mall-integration-hardening-design.md §3 · §11)로 옮기고 비운다.
> C71-DDL-1 · 1028 Harold 실행 · customer_stores.consent_source_at 있음(timestamp with time zone · NULL 허용) · 되돌리기 = 그 설계서 §3 DDL-1 행

```sql ddl:C71-DDL-1
ALTER TABLE customer_stores ADD COLUMN consent_source_at timestamptz NULL;
```

> C71-DDL-3 · 1028 Harold 실행 · customers.consent_source_at 있음(timestamp with time zone · NULL 허용) · 되돌리기 = 그 설계서 §3 DDL-3 행

```sql ddl:C71-DDL-3
SET lock_timeout = '3s';
ALTER TABLE customers ADD COLUMN consent_source_at timestamptz NULL;
```

> C73-DDL-2 · 1028 Harold 실행 · company_integrations.webhook_secret = text(before 100 → 길이 NULL) · 되돌리기 = 남겨도 무해(넓힘) · 정의 해시 대조 = 다음 대조 때

```sql ddl:C73-DDL-2
SET lock_timeout = '3s';
ALTER TABLE company_integrations ALTER COLUMN webhook_secret TYPE text;
```

> C73-DDL-4 · 1028 Harold 실행 · cdp_identity_links.server_verified_at 있음(timestamp with time zone · NULL 허용 · before 0행) · 되돌리기 = 남겨도 무해(칸 추가) · 정의 해시 대조 = 다음 대조 때

```sql ddl:C73-DDL-4
SET lock_timeout = '3s';
ALTER TABLE cdp_identity_links ADD COLUMN server_verified_at timestamptz NULL;
```

> C84-DDL-2 · 1031 Harold 실행(코드 bb719adf 배포 뒤 · 순서 바뀜 · 그 사이 발송 전 안내는 건너뛰고 경보 · 발송은 진행) · journey_pretest_schedules.notice_attempts 있음(smallint · NOT NULL · 기본 0) · 되돌리기 = 남겨도 무해(옛 코드가 읽지 않음) · 정의 해시 대조 = 다음 대조 때

```sql ddl:C84-DDL-2
SET lock_timeout = '3s';
ALTER TABLE journey_pretest_schedules ADD COLUMN IF NOT EXISTS notice_attempts smallint NOT NULL DEFAULT 0;
```

> C84-DDL-1 · 1031 Harold 실행(코드 bb719adf 배포 뒤 · C84-DDL-2 다음) · journey_step_campaigns.result_notice_at(timestamp with time zone · NULL 허용) · result_notice_attempts(smallint · NOT NULL · 기본 0) · result_notice_sent(integer · NULL 허용) 있음 · 기준선 UPDATE 10 · 남은 NULL 0 · 되돌리기 = 남겨도 무해(새 코드는 칸이 없으면 결과 안내를 건너뛴다) · 정의 해시 대조 = 다음 대조 때

```sql ddl:C84-DDL-1
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE journey_step_campaigns
  ADD COLUMN IF NOT EXISTS result_notice_sent integer NULL,
  ADD COLUMN IF NOT EXISTS result_notice_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS result_notice_attempts smallint NOT NULL DEFAULT 0;
UPDATE journey_step_campaigns jsc
   SET result_notice_sent = COALESCE(c.sent_count, 0), result_notice_at = NOW()
  FROM campaigns c
 WHERE c.id = jsc.campaign_id AND jsc.result_notice_at IS NULL;
COMMIT;
```
