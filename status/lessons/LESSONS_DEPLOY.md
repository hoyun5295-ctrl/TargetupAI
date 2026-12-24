# LESSONS — Deploy / SSH / 빌드 / 의존성 사고

> **참조**: 배포 명령어 안내 / SSH / 빌드 / 의존성 작업 시 우선 정독.
> **원본**: 옛 `LESSONS_LEARNED.md` §3 안 배포 관련 사고 분할 (D215+ 도메인 분할 — 2026-05-24).

---

## 핵심 원칙

- **★ 같은 백엔드로 보내는 nginx 사이트가 여럿이면 한 사이트에만 건 허용 목록은 문이 아니다 — 앱이 두 번째 겹으로 같은 판정을 한다 (2026-10-27 080 콜백)** — 080 수신거부 콜백 허용 목록(6개 IP + deny all)이 hanjul.ai 사이트에만 있었고 app.hanjul.ai · sys.hanjullo.com 이 /api/ 전체를 그대로 넘겨 누구나 부를 수 있었다. 공개 콜백 · 웹훅은 앱이 출발지(req.ip = nginx 가 넘긴 X-Forwarded-For)를 직접 보고(공용 판정 `utils/ip-allowlist.ts`), 켜기 전에 접근 기록으로 정상 출발지를 증명한다(1027 = 183.98.207.13 한 곳).
- **★ 의존성을 지우면 그 꾸러미 안에 딸려 와 있던 패키지를 빌려 쓰던 코드가 깨진다 — 코드가 여는 패키지는 package.json 에 직접 선언한다 (2026-10-26 의존성 보안판)** — 쓰지 않는 bullmq 를 지우자 그 안의 uuid 를 import 하던 6개 파일이 tsc 에서 깨졌다(선언 없이 node_modules 맨 위에 올라온 사본을 쓰고 있었다). 같은 꼴인 pngjs(qrcode 안)는 require 라 tsc 도 못 잡고 운영에서 처음 터진다. 계약 시험 = 뿌리 대장 R21(코드 import ⊆ 선언 · 운영 선언 ⊆ 코드 import).
- **★ Node 24 의 npm 11 은 의존성 설치 스크립트(postinstall)를 기본으로 건너뛴다 — 필요한 것은 package.json `allowScripts` 에 판 고정으로 허용한다 (2026-10-26)** — puppeteer 의 Chrome 내려받기 · esbuild 확인 스크립트가 조용히 빠지고 설치는 성공으로 끝난다(puppeteer 는 그다음 launch 에서 Chrome 없음으로 실패). 허용 = `npm install-scripts approve <패키지>`(판 고정 기록) · 쓰지 않는 것은 `deny`. 판을 올리면 고정 항목이 안 맞아 다시 막히므로 같은 커밋에서 다시 approve 한다. 서버 판정 = `npm ci` 출력에 `> puppeteer@판 postinstall` 줄이 있는가.
- **★ 같은 iptables 체인을 부팅 장치 두 곳이 쓰면 순서가 곧 차단이다 — 영구 규칙의 소유는 한 곳(서비스 파일)이고, 손으로 넣은 `iptables -I` 는 그 파일에 옮겨 적기 전엔 끝난 게 아니다 (2026-10-14 [B-1014-1](../BUGS.md))** — 0820 .65 허용을 손으로 넣고 after.rules 에 영속화했지만 0707 `pay-ingest-fw.service` 가 부팅 때 자기 묶음(.65 없음)을 체인 위에 넣어 그 DROP 이 .65 를 가렸다. 7일 동안 게이트웨이 통계만 조용히 끊겼고(중계 3대는 정상) 직원 접수로 발견. 처방 = 서비스가 `-F` 뒤 전 규칙을 다시 쓴다. 규칙을 더할 때는 `iptables -S <체인>` 으로 "묶음 하나 · DROP 맨 끝"을 확인한다.
- **★ "배포했어, 확인해줘" = 확인 명령을 드리고 Harold님이 붙인 출력을 판독한다 — 운영 사이트·API에 내가 직접 요청하지 않는다(curl·공개 URL·브라우저 포함) (2026-10-04 선불 요금제 이용 기간)** — 확인 요청을 받고 hanjul.ai 첫 화면·번들을 curl로 받아 문자열을 대조하고 운영 API 경로를 토큰 없이 호출했다. Harold "서버에 접속하거나 뭘 하거나 하지 말랬지 · 그냥 명령어를 주라고". SSH 금지만 지킨 것이 아니라 **운영에 닿는 모든 요청이 금지 범위**다. 판독 순서(그날 실제로 쓴 3단계) = ①`git log --oneline -1`(서버 HEAD = 커밋) ②`pm2 describe <앱> | grep -iE "uptime|created at"`(재시작 시각) ③`git reflog -1 --date=iso`(pull 시각) → **pull < 재시작 < 빌드**면 완료. 로컬 저장소 대조(커밋 시각·원격 해시)까지만 내가 한다. memory `feedback_no_operation_verification_by_ai`.
- **★ 같은 작업 트리를 여러 세션이 쓰면 `tp-push`가 남의 미완성 변경까지 커밋한다 — 파일을 지정해 커밋한다 (2026-10-04)** — 이 세션의 1차 코드가 플래너·연동 세션의 커밋(`c8da552e`)에 "Codex 미실행" 상태로 함께 들어갔고, 정정 커밋 때는 다른 세션의 SDK 번들 8개가 트리에 섞여 있었다. `tp-push` = 타입체크 → **git add 전체** → commit → push. 커밋 안내 전에 `git status --short`로 내 파일만 가려 `git add <경로들>`로 안내하고, 푸시 전에 `git log --oneline origin/main..HEAD`로 딸려 갈 커밋을 확인한다. **DDL 은 정정분 배포가 확인된 뒤에만** — 1차 코드가 먼저 올라갔어도 DDL 전이면 기능이 안 돌게 만들어 두었기 때문에 무사했다(컬럼 부재 = 기존 동작).
- **★ Codex 리뷰가 `400 model is not supported when using Codex with a ChatGPT account`로 9초 만에 죽으면 계정이 아니라 리뷰 도구의 CLI 판이 낮은 것이다 — CLI 를 올린다 (2026-10-04 → ★1123 바로잡음)** — 1004 에는 옛 모델(`gpt-6-astra`)로 내려 돌렸는데, 1123 실측으로 원인은 CLI 판(0.153.4 = 새 모델 400 · 0.171.0 = `gpt-6.2-sol` 정상)이었다. 리뷰 = `gpt-6.3-astra`(★1214 교체 · 0.171.0 = 400 · 0.177.4 = 정상) · 깊이 `high` · 하위 에이전트 0. 실행 절차 원본 = [CODEX-RUNBOOK §1-1 · §4](../CODEX-RUNBOOK.md).

- **★ 배포 명령은 서버만이 아니라 실행 계정까지 적는다 — root 셸에서 pull·빌드·pm2 를 돌리면 pm2 「not found」 + root 소유 파일이 남아 다음 배포가 막힌다 (2026-10-03 오류접수 7건 배포)** — 안내에 「.62」만 적었더니 root 셸에서 풀·프론트 빌드·pm2 가 돌았다. pm2 는 administrator 소유라 「Process or Namespace targetup-backend not found」, `.git`(index·refs)·`dist`·소스 일부가 root 소유가 됐다(0910 과 같은 일). 복구 = root 셸에서 `chown -R administrator: /home/administrator/targetup-app` → root 소유 0 확인 → administrator 로 재기동. **나눔: git·빌드·pm2 = administrator 셸 · docker DB 명령 = root 셸** · 빌드와 풀의 순서를 출력으로 못 가리면 빌드 산출물의 새 코드 표식(난독화되지 않는 속성명)으로 확인한다.
- **★ 운영 프론트 빌드 결과에서 글자를 찾아 「배포됐다 · 안 됐다」를 가리지 않는다 — 문자열 절반이 무작위로 난독화된다 (2026-10-01)** — `vite.config.ts` 운영 모드 = `stringArrayThreshold: 0.5` · base64. 같은 빌드에서 표식 하나는 찾히고(1) 하나는 0 이 나왔다. **있으면 근거지만 0 은 근거가 아니다.** 프론트 배포 확인 = ① 서버 소스에 그 코드가 있는가(`grep -c` · `src/`) ② `dist/index.html` 시각이 그 소스 시각보다 뒤인가. 로컬 실측용 빌드는 개발 모드(`vite build --mode development`)라 난독화가 없다. **재발 2026-11-22(C153)**: 배포 확인 줄에 프론트 청크 글자 grep(「ask/sent/」)을 덧붙였다가 0 이 나왔다(백엔드 표식은 맞았다). 배포 확인 명령을 쓰기 전에 이 절을 열지 않은 것이 원인 → 프론트는 `dist/index.html` 시각 + 청크 이름(`ls dist/assets`) + 화면으로만 본다.
- **★ 레포가 실어 나를 산출물이 `.gitignore` 전역 패턴에 걸리면 push가 조용히 성공하고 서버에만 없다 (2026-08-16 진단 seed)** — 문항 seed를 `scripts/sql/*.sql` 파일로 만들어 tp-push했는데 `.gitignore`의 `*.sql`(데이터 덤프용 전역 무시)에 걸려 **커밋에서 빠졌다.** git은 경고하지 않고 push도 성공하며, 서버에서 `git pull`이 `Already up to date`를 찍은 뒤 `No such file or directory`로만 드러난다. **처방 = ①레포가 실행·배포에 쓰는 산출물(seed·마이그레이션·픽스처)을 새 폴더에 만들 때는 그 폴더가 무시 패턴에 걸리는지 먼저 확인한다(`git check-ignore -v <경로>` 한 줄) ②전역 패턴은 유지하고 폴더만 예외로 뚫는다(`!scripts/sql/*.sql`) ③예외 줄에 사고 경위를 주석으로 남긴다** — 다음 사람이 "왜 예외가 있지"로 지우면 같은 사고가 재발한다. 부수: 긴 SQL을 **터미널에 붙여넣지 마라**(입력 버퍼·자동 개행으로 중간이 잘려도 JSON이 우연히 파싱되면 조용히 불완전한 행이 들어간다). 표준 = 파일 + `docker exec -i … psql -U … < 파일`, 확인은 `jsonb_array_length` 같은 **내용 카운트 SELECT**(행 존재 확인만으로는 잘림을 못 잡는다).
- **★ pre-push를 막은 게 "테스트 실패"가 아니라 "테스트가 느려서"일 수 있다 (2026-08-17 마케팅 진단 v8 push 차단)** — 실패 출력이 `Test timed out in 5000ms`면 단정 실패가 아니라 **타임아웃**이다. 불변식 위반이 아니라 그 테스트가 못 끝난 것이고, 원인은 대개 소스 전수 스캔이 **테스트마다 트리를 다시 읽는** 구조다(실측 573파일·12MB × 불변식 3 = 동기 읽기 1,719회. 168개 테스트 파일이 병렬로 도는 러너 + 실시간 검사 환경에서 기본 5초를 넘긴다). **처방 = 타임아웃을 늘리는 게 아니라 루트별 1회만 읽어 캐시한다**(`src/utils/__tests__/source-scan.ts` — 테스트 전용 공용 스캐너). 2026-08-03에 `brand-axis-invariants`만 60초로 늘려 둔 적이 있는데, 그 증상 처치가 뿌리를 남겨 다른 파일에서 그대로 재발했다. **같은 형태의 스캔 테스트를 새로 만들 때는 자기 walker를 두지 말고 이 스캐너를 쓴다.** 판별 = `readdirSync` grep(테스트 파일 한정).
- **★ 의존성이 늘어난 배포에서 `npm install` 단계를 빠뜨리면 백엔드가 크래시 루프에 빠진다 = 전 API 다운 (2026-08-26 대행발송 이메일 접수 · 3분)** — 신규 의존성(`mailparser`)을 추가하고 배포 인계문에 서버 `npm install`을 안 적었다. **safe-build는 `node_modules/typescript`가 있으면 npm install을 건너뛰고**(0815에 이미 기록된 함정), 백엔드는 **ts-node가 `src/app.ts`를 직접 실행**하므로 모듈이 없으면 컴파일 자체가 실패한다 — 빌드는 통과했는데 pm2가 07:42부터 재시작을 반복했고 API 전체가 죽었다(로그 지문 = `error TS2307: Cannot find module '<패키지>'` + 그 뒤 줄줄이 `TS7006 implicitly has an 'any' type`, ↺ 카운트 증가). **처방 = ①`package.json` 의존성이 바뀐 배포는 인계문에 `cd packages/<pkg> && npm install`을 반드시 넣는다(OPS §2-2 2번) ②`.env`를 함께 바꿨으면 재시작은 `pm2 restart <앱> --update-env`다(reload는 env를 다시 읽지 않는다) ③배포 후 확인은 pm2 status의 ↺ 증가 여부 + 그 기능의 부팅 로그 한 줄로 한다("online"만으로는 크래시 루프를 못 가른다).** 부수 = 서버 npm install이 lock 파일을 고쳐 다음 `git pull`이 거부될 수 있다(OPS §2-2 4-1 · lock만 버린다). ⛔ **진단 순서**: 워커·기능 로그가 0줄이면 "로그가 밀렸나"를 의심하기 전에 **에러 로그부터** 본다 — 이번엔 out 로그가 비어 있고 error 로그에 전부 있었다. 경위 = 대행발송 설계서 §11 0826(3)행 · memory `feedback_deploy_handoff_follows_ops_doc`.
- **★ `pm2 reload`가 "✓"를 찍어도 프로세스가 안 바뀔 수 있다 — 판정은 uptime과 dist 시각 대조로 한다 (2026-09-04 정산·DM 배포)** — build:safe 두 개를 돌리고 `pm2 reload targetup-backend`를 실행해 `[PM2] [targetup-backend](1) ✓`까지 받았는데, **프로세스는 26분 전 것 그대로였다.** Node는 시작 시점에 모듈을 읽으므로 그 뒤 `dist`가 바뀌어도 **이미 로드된 코드는 안 바뀐다** — 화면·API는 옛 동작을 그대로 하고, `pm2 status`는 `online`이라 아무 신호가 없다. 그냥 넘어갔으면 "배포했는데 그대로"가 되고, 그 상태로 정산서를 발행했으면 옛 로직으로 청구된다. **판정 = ①`pm2 describe <앱> | grep -iE "uptime|created at"` 의 uptime이 배포 시각 이후로 리셋됐는가 ②`stat -c '%y %n' <dist의 변경 파일>` 과 프로세스 시작 시각 비교 — 파일이 더 나중이면 그 코드는 안 실려 있다.** `pm2 status`의 `online`·`↺` 증가만으로는 못 가른다(↺는 이전 값을 모르면 무의미하고, online은 옛 코드로도 online이다). ⛔ **dist에 코드가 들어간 것(`grep -rl` 로 확인)과 그 코드가 실행 중인 것은 다른 사실이다** — 이번에 dist 4파일 반영은 확인됐는데도 프로세스가 옛 것이었다. 배포 확인은 **산출물 축과 프로세스 축을 따로** 밟는다.
- **★ 배포 명령을 기억으로 재구성하지 마라 — `status/OPS.md` §2-2에서 복사한다 (2026-08-16 재발)** — 레포 루트에서 `npm run build:safe`를 안내해 `Missing script`로 배포가 멈췄다. **build:safe는 루트 스크립트가 아니라 `packages/backend`·`packages/frontend` 각각의 스크립트**이고, 프론트가 바뀌었으면 두 번 돌린 뒤 `pm2 reload targetup-backend`까지가 한 벌이다. 안내문은 매번 OPS.md 해당 절을 열어 그대로 옮긴다 — "지난번에 이랬지"는 근거가 아니다.
- **nginx `location = /` 에 `alias`를 쓰면 500** (2026-07-28, invitobiz 종료 안내) — URI가 `/`로 끝나 nginx가 alias 대상을 디렉터리로 보고 뒤에 `/`를 덧붙인다. 같은 서버의 `location = /transition { alias …html; }`은 URI가 슬래시로 안 끝나서 되던 것이라 "되던 패턴"으로 착각하기 쉽다. **루트에 단일 파일을 물릴 때는 `root` + `try_files /파일 =404;`**. 반영 전 `nginx -t`는 통과하므로(문법은 정상) 반드시 실제 응답 코드로 확인한다.
- **대화형 셸에 붙여넣는 heredoc에 탭을 넣지 마라** (2026-07-28, 레거시 143) — readline이 탭을 **파일명 자동완성**으로 처리해 완성 목록이 입력에 섞이고 파일이 조용히 오염된다. **셸 종류 문제가 아니다** — 143은 bash인데도 발생했다(`$(date …)` 치환이 정상 동작하는 것으로 확인. 프롬프트가 `[user@dir]` 커스텀이라 csh로 오인하기 쉽다). 들여쓰기는 **공백으로만** 하고, 쓴 뒤 `cat`으로 육안 확인한다. 같은 세션에서 공백 heredoc은 전부 정상이었고 탭을 쓴 것만 깨졌다.
- **`grep tomcat6`은 `tomcat6_b`도 잡는다** (2026-07-28) — 143에서 8080=PAY(`/usr/local/tomcat6`) / 8070=invitobiz(`/usr/local/tomcat6_b`)로 **완전히 다른 톰캣**이다. 정지 판정은 프로세스 이름이 아니라 `catalina.base` 값과 `netstat` 포트로 한다.
- **`atomic safe-build` 강제** — `npm run build:safe` 만 허용. `tp-deploy-full` 절대 금지 (D145 9시간 사고)
- **AI SSH 직접 실행 절대 금지** — D93 IP 차단 사고
- **`sudo` 안내 절대 금지** — root 권한 = Harold 본인 직접 진입
- **devDependencies 자동 보정** — safe-build.sh 안 `npm install --include=dev` (D151-6)
- **vite.config.ts / tsconfig.json import 추가 시 package.json 의존성 grep 자가 검증 의무** (D184-fix)
- **표준 출력 형식 의무** — tp-push + 절대 경로 build:safe (`/home/administrator/targetup-app/...`)
- **PM2 process 변경 안내 룰** — pm2 delete + pm2 start 패턴 절대 금지 (D183 사이트 다운 사고). atomic pm2 reload / startOrReload 우선
- **신규 파일 작성 후 git pull 단독 안내 절대 금지** — tp-push 표준 종료 멘트만
- **버전 고정 URL로 서빙되는 산출물(인앱 SDK) = "어느 버전 폴더에 넣었나"가 곧 배포다** (2026-07-17 B-0717-1) — 자사몰 스니펫은 `/sdk/v0.3.9/hanjul.min.js`처럼 **버전을 URL에 박아** 로드한다. 새 빌드를 최신 폴더(v0.3.11)에만 복사하면 옛 버전을 부르는 몰(팝폰 웹)은 새 코드를 **영원히** 못 받는다 — 소스·서버·데이터가 전부 정상인데 화면만 안 바뀌어 "고쳤는데 안 된다"의 전형이 된다(0716엔 v0.3.8/9/10 전부 동기화한 관행이 0717에 누락되며 발생). 진단 = `curl -s https://app.hanjul.ai/sdk/<몰이_부르는_버전>/hanjul.min.js | grep -c <신규마커>` (몰이 부르는 버전은 몰 HTML에서 실측: `curl -sL <몰> | grep -o '[^"]*hanjul[^"]*'`). 근본 대책 = **`packages/sdk-js/scripts/sync-serving-folders.mjs` + `npm run sync:serving`(build:all에 연결)** — dist/iife를 v0.3.8+ 전 서빙 폴더에 자동 복사(수동 복사 관행 폐기). ★서빙 실물 위치 = `packages/backend/sdk-serving/`(2026-07-18 company-frontend 폐기로 이전 — URL·서빙 CT 불변). 서빙 CT(`utils/sdk-serve.ts`)는 파일을 **무기한 메모리 캐시**하므로 SDK 갱신 배포 = **pm2 restart 필수**(frontend build:safe만으론 옛 바이트가 계속 나감).

---

## 사고 이력

### 2026-09-30 (66번 소스 동기화 — targetup 묶음이 한 번도 만들어진 적 없음)
- **사례**: `Sync-Source66.ps1 -Project targetup` 이 "Unsafe source: .claude/worktrees/…" 로 멈췄다. CureOPS artifacts 에 bito-gateway 묶음은 여럿인데 targetup 묶음은 0개 — 9-27 `.claude/skills` 정션을 고친 뒤에도 정렬상 다음 차례에서 계속 막혀 있었다.
- **Root cause**: 묶음은 `git ls-files --cached --others --exclude-standard`(추적 + 무시 안 된 미추적) 전부를 담고, 링크 · 하드링크 · 파일 아닌 항목이면 멈춘다. Claude Code 가 노트북에 만드는 `.claude` 하위(스킬 정션 · 에이전트 worktree)가 무시 목록에 없었다.
- **대책**: `.gitignore` 에 `.claude/worktrees/` 추가 + 추적 제외. **막히면 한 건씩 고치지 말고 작업 폴더 전수(링크 · 하드링크 · 안쪽 .git)를 먼저 훑는다** — 0930 전수 = 스킬 정션 8 + worktree 2 외 0건.

### 2026-06-19 (싱크에이전트 INSTALL bat 한글 → 2008R2 cp949 파싱 깨짐 = 설치 실행 실패)
- **사례**: 싱크에이전트 1053 수정 때 INSTALL bat에 한글 안내문(`chcp 65001` 동반)을 추가 → 2008R2(cp949 콘솔)에서 bat 명령들이 깨져 "X은(는) 명령 아님" 연발 + diagnose.txt 생성 실패 = 설치 자체가 실행 불가.
- **Root cause**: cmd.exe는 배치파일을 현재 콘솔 코드페이지로 파싱한다. UTF-8 한글이 든 bat는 cp949 콘솔에서 명령 파싱이 깨진다(`chcp 65001`이 있어도). cp949 콘솔 실측 — 한글 bat = 명령 깨짐 / ASCII bat = 정상.
- **대책**: **배포되는 .bat는 ASCII 영문 전용.** 화면에 보여줄 한글은 bat가 아니라 데이터 파일(diagnose.txt)에 두고 `chcp 65001` + `type`으로. diagnose.txt에 실리는 exe 콘솔 출력도 영문 권장.
- **교훈**: **콘솔/설치 검증은 실제 cp949 콘솔에서.** Win11 기본 UTF-8 콘솔 통과는 2008R2 보장이 아니다(1차 검증을 Win11에서만 해서 못 잡음). 구형 OS 대상 산출물은 그 OS의 코드페이지 조건에서 검증.

### D184-fix (vite.config.ts import vs package.json devDependencies 불일치 — 2달+ 누적)
- **사례**: 운영 서버 company-frontend `npm run build:safe` 실패 — `ERR_MODULE_NOT_FOUND: Cannot find package 'vite-plugin-javascript-obfuscator'`.
- **Root cause**: `1ca6ee8 코드난독화` commit (2026-03-08) 영역 `packages/company-frontend/vite.config.ts` import 추가 + `package.json` devDependencies 등록 누락. 2달+ 누적 (운영 빌드 영역에서 처음 발현 — 로컬 node_modules cache).
- **대책**: `vite.config.ts` / `tsconfig.json` / 모든 config 파일 import 추가 시 `package.json` 의존성 등록 grep 자가 검증 의무.
- **교훈**: atomic safe-build가 옛 dist 유지로 사이트 차단 0초 안전했지만, 검증 시점이 운영 빌드까지 지연 = 2달+ 누적 사고.

### D183 (PM2 process 변경 시 사이트 다운 사고)
- **사례**: ecosystem.config.js 신규 영역에서 git push 절차 누락 + pm2 delete 박은 영역 = 사이트 영역 다운 사고.
- **대책**: pm2 delete + pm2 start 패턴 절대 금지. atomic `pm2 reload` / `startOrReload` 우선. 신규 파일 작성 후 = tp-push 표준 종료 멘트만 (git pull 단독 안내 X).

### D151-6 (devDependencies skip — 한 세션 2회 반복)
- **사례**: 운영 서버 `NODE_ENV=production` → `npm install`이 devDependencies skip → tsc 빌드 1,310 에러(backend) → 21,328 에러(frontend) 한 세션에서 동일 패턴 반복.
- **Root cause**: atomic safe-build (D145)가 옛 dist 유지로 사이트 차단 0초였지만 새 dist 미진입 = 운영 stale. 메모리 박는 것만으론 동일 세션 2회 반복 차단 불가.
- **대책**: `packages/backend/scripts/safe-build.sh` + `packages/frontend/scripts/safe-build.sh` 첫 단계에 `if [ ! -d "node_modules/typescript" ]; then npm install --include=dev; fi` 추가 — 다음 빌드부터 자동 보장.

### 2026-07-25 — `git pull` 실패를 확인 안 하면 **옛 코드가 성공적으로 재빌드된다** ★ 신규
- **사례**: 정산 xlsx 전환 배포에서 첫 명령 `git pull`이 `error: Your local changes to the following files would be overwritten by merge: packages/backend/package-lock.json` → `Aborting`으로 끝났는데, 그 뒤 `npm install` → `build:safe` → `pm2 reload` → 프론트 `build:safe`를 **전부 성공적으로 완주**했다. 빌드 로그는 초록불(`✅ atomic swap 완료`), pm2도 정상 리로드. **그런데 반영된 건 하나도 없었다** — 서버 HEAD가 그대로였다.
- **왜 안 걸렸나**: 배포 체인의 각 단계가 앞 단계 성공을 전제하지 않는다. `git pull`이 죽어도 소스는 옛 상태로 멀쩡히 존재하므로 빌드는 당연히 성공한다. **"빌드 성공"은 "새 코드"를 뜻하지 않는다.**
- **조기 발견 신호(놓쳤던 것)**: `npm install`이 `up to date, audited 461 packages`를 냈다. 신규 의존성(exceljs)을 추가한 배포라면 `added N packages`가 떠야 한다. 이 한 줄이 pull 실패를 그 자리에서 알려주고 있었다.
- **원인**: 서버에서 과거에 `npm install`을 돌려 `package-lock.json`이 미커밋 변경 상태로 남아 있었고, 이번 커밋이 같은 파일을 건드려 충돌. 신규 의존성 추가 배포마다 재발하는 구조다(0722 `html-to-image` 때도 동일 계열).
- **대책**:
  1. 배포 첫 단계는 `git pull`이 아니라 **`git pull` 결과 확인**이다. `Fast-forward` + 변경 파일 목록이 안 나오면 거기서 멈춘다. 안내문에도 기대 출력을 함께 적는다.
  2. 신규 의존성 배포는 `npm install` 출력이 `added N packages`인지 확인한다. `up to date`면 pull이 안 된 것이다.
  3. 락파일 충돌 해소는 **그 파일만** 되돌린다 — `git checkout -- packages/backend/package-lock.json`. `git stash`/`git checkout -- .`은 금지: 서버엔 uploads 삭제분 등 다른 미커밋 변경이 쌓여 있어 함께 되살아난다.
  4. 배포 종료 판정은 로그가 아니라 **산출물 실측** — `git log --oneline -1`이 origin과 같은지, 신규 모듈이 `node_modules/`와 `dist/`에 실존하는지.
- **교훈**: 배포 로그의 초록불은 "명령이 성공했다"이지 "의도가 반영됐다"가 아니다. 이관·빌드와 같은 계열(LESSONS_BACKEND:29 "완료는 자기 카운트가 아니라 외부 기준 차집합으로 증명된다").

### D145 (5/7 배포 사고 — 가장 치명적)
- **사례**: `tp-deploy-full` 스크립트 실행 중 frontend vite 빌드 실패 → `dist` 폴더 빈 채로 종료 → **9시간 거래처 차단 장애**.
- **대책**:
  1. `tp-deploy-full` 안내 절대 금지
  2. 빌드 = 반드시 `atomic safe-build` (`npm run build:safe`)
  3. dist-new → 검증 → atomic swap. 빌드 실패 시 옛 dist 유지 = 차단 0초

### D93 (서버 SSH 계정 잠금)
- **사례**: AI가 스스로 SSH 접속 시도 → 비밀번호 오류로 IP 차단 → Harold님 접속까지 막힘.
- **대책**: AI의 SSH 접속 + 시스템 명령어 직접 실행 일절 금지.

---

## 표준 출력 형식 (`feedback_push_and_deploy_commands` § 4-1)

매 수정 완료 시 답변 끝에 다음 매트릭스 출력 (D188 Harold 명시 — 무조건 이 형식):

### 한줄로 (targetup)

```
작업이 완료되었습니다. Harold님, 아래 명령어로 푸시 + 배포 진행해 주세요.

## 1. 로컬 PowerShell 푸시
tp-push "작업내용 한 줄 요약"

## 2. 서버 SSH 풀 + 빌드 (Harold님 직접 진행)
ssh administrator@58.227.193.62
cd /home/administrator/targetup-app && git pull

### backend 변경 시
cd /home/administrator/targetup-app/packages/backend && npm run build:safe
pm2 restart all

### frontend 변경 시 (hanjul.ai + sys.hanjullo.com)
cd /home/administrator/targetup-app/packages/frontend && npm run build:safe

### (company-frontend = 2026-07-18 폐기 — 관리자 화면 nginx 차단 + 패키지 제거. 고객사 관리자 = hanjul.ai "관리" 메뉴)
```

### 한줄전단 (hanjulDM)

```
작업이 완료되었습니다. Harold님, 아래 명령어로 푸시 + 배포 진행해 주세요.

## 1. 로컬 PowerShell 푸시
hdm-push

## 2. 서버 SSH 풀 + 빌드 (Harold님 직접 진행)
ssh administrator@58.227.193.62
cd /home/administrator/hanjuldm-app && git pull

### backend 변경 시
cd /home/administrator/hanjuldm-app/packages/backend && npm run build:safe
pm2 restart hanjuldm-api

### 로그 확인
pm2 logs hanjuldm-api --lines 100
```

---

## 프론트 배포 확인 — 난독화 산출물의 문자열 grep 은 확률적이다 (★2026-09-14)

- `vite.config.ts` 난독화가 `stringArray: true` + `stringArrayEncoding: ['base64']`(threshold 확률적)라 **문자열 리터럴의 약 절반이 빌드마다 다른 선택으로 배열에 인코딩**된다. 같은 한글 문구가 어느 빌드에선 grep 1, 다음 빌드에선 0 이다(0914 "관리자 승인으로 연결" 로컬·서버 모두 0 · "우커머스 연동" 은 1).
- **처방**: 프론트 반영 확인은 ①`stat -c %y dist/index.html`(빌드 시각) + build:safe 성공 로그 ②화면 육안(해당 버튼·문구) ③꼭 문자열로 보려면 후보 3개 이상을 OR 로 묶는다. 백엔드 dist(tsc 산출물 · 난독화 0)는 문자열 grep 이 확정적이다.

## 금지 사항

- `tp-deploy-full` 안내 (D145 9시간 사고)
- `npm run build` 안내 (atomic 아닌 일반 빌드 — dist 임시 빈 상태 사고 위험)
- `ssh administrator@...` 직접 실행 (D93 IP 차단 사고)
- `sudo` 안내 (root 권한 = Harold 직접 판단)
- backend 변경 누락 시 pm2 재시작 누락 (옛 코드 그대로 동작)
- 한줄로 작업에 `hdm-push` 안내 (혼용)
- 한줄전단 작업에 `tp-push` 안내 (혼용)
- 변경 안 한 영역 빌드 안내 (자원 낭비)
- 한줄전단에 `pm2 restart all` 안내 (한줄AI까지 재시작되어 영향 사고) — 반드시 `pm2 restart hanjuldm-api`
- preview 도구 (mcp__Claude_Preview__*) 사용 (Harold 명시 D187-fix2 절대 금지 — `feedback_no_preview_verification`)

---

## 자가 검증 매트릭스 (배포 안내 시)

- [ ] `tp-deploy-full` 단어 포함 X
- [ ] `ssh administrator@...` 명령어 안내 (Harold 직접 실행 명시 — AI 실행 X)
- [ ] `sudo` 단어 포함 X (`feedback_no_sudo_use_echo` 정합)
- [ ] 절대 경로 (`/home/administrator/targetup-app/packages/backend/...`) 명시
- [ ] backend 변경 시 `pm2 restart all` 포함
- [ ] 변경 안 한 영역 빌드 명령어 미포함
- [ ] 한줄로 ↔ 한줄전단 혼용 X (working dir로 식별)
- [ ] preview 도구 사용 X
- [ ] 새 config 파일 import 추가 시 package.json devDependencies 등록 grep 검증
- [ ] PM2 변경 시 `pm2 delete` 패턴 X (`pm2 reload` 또는 `startOrReload` 우선)

### 2026-10-02 요청 제한 뒤에 자동 차단이 붙어 있으면, 정상 사용의 "한꺼번에 많이"가 곧 고객사 전체 차단이다 ([B-1002-2](../BUGS.md))
- **사고**: nginx 가 `/api/` 전체를 IP 당 초 30건으로 제한했고 DM 이미지 경로가 그 안에 있었다. DM 화면 하나가 이미지 100장 이상을 한꺼번에 불러 429 가 났고, fail2ban(`nginx-limit-req`)이 그 로그를 보고 고객사 공인 IP 를 1시간 차단했다. 고객 화면은 로그인 실패가 아니라 `ERR_CONNECTION_TIMED_OUT` 이었다(회사 PC 전부). 9/30 에도 같은 차단이 있었는데 그때는 원인을 못 잡았다.
- **보는 순서**: 브라우저의 연결 시간 초과 = 앱보다 아래에서 막힌 것이다. 앱 차단 표(`login_blocks`)가 0건이면 nginx 접속 로그의 **그 IP 마지막 요청과 429** → fail2ban 로그의 `Ban` 순서로 본다. 배포(백엔드 재기동)는 502 로 보이지 특정 IP 만 끊기지 않는다.
- **규칙**: ① 이미지·정적 파일처럼 한 화면이 한꺼번에 부르는 경로는 API 요청 제한과 **위치 블록을 따로** 둔다 ② 요청 제한을 걸 때는 그 로그를 읽는 자동 차단(fail2ban)이 있는지 함께 본다 — 제한은 요청 하나를 거절하지만 차단은 회사 전체를 끊는다 ③ 새 화면이 `/api/` 로 한꺼번에 많은 요청을 내면 같은 일이 난다 → 걸린 경로는 `zgrep "limiting requests" /var/log/nginx/error.log*` 로 실데이터로 센다. 설정·명령 = [OPS §4-3](../OPS.md).

### 2026-10-14 (싱크에이전트 oracle zip = 동봉 바이너리가 요구하는 런타임까지 싣는다 · 설치 bat 는 종료 코드로 갈린다)
- **사례**: Instant Client 11.2 의 dll 269개(oci.dll 포함)가 VC80 CRT 8.0.50727.762 를 요구하는데 Server 2016 엔 없다. 이 PC 엔 있어 smoke 가 통과했고 Codex 1R 이 잡았다.
- **대책**: 스테이징의 `vcredist_x64.exe` 를 zip 에 싣고 설치 bat 가 동봉돼 있으면 늘 `/q` 로 실행한다(WinSxS 폴더 이름으로는 .42 와 .762 를 못 가른다). 종료 코드 3010 = 재부팅 안내 뒤 중단 · 0 외 = 중단 · 파일 없으면 manifest blocker. 규칙 소유 = FEATURE-SYNC-AGENT §5.
- **교훈**: 산출물의 요구 런타임은 dll 매니페스트로 읽는다(검증 PC 통과는 증거가 아니다). bat 분기는 실제 cmd 로 리허설한다(exe 한 줄만 `cmd /c exit N` 으로 바꿔 네 갈래). 내려받은 설치 파일은 실행하지 않고 서명 + cab 을 잘라 `expand.exe` 로 푼 MSI 의 버전 문자열로 확인한다.


### 2026-11-02 백엔드 재시작은 적재 중 대량 발송이 0건일 때만 · pull 출력의 gc 경고는 서버 저장소 손상 신호다 (C94 배포)
- **재시작 게이트**: 백엔드는 fork 1프로세스라 재시작이 적재 중인 직접발송 청크를 끊는다(끊기면 일부만 발송된 채 끝날 수 있음 · ecosystem 주석). 종료 대기(kill_timeout 12초 · C95)는 이름으로 하는 재시작에 적용되는지 미확인. 확인과 재시작 사이(빌드 몇 분)에 새 발송이 시작될 수 있어 **확인과 재시작을 한 줄 조건으로** 묶는다(명령 = [OPS.md](../OPS.md) §2-2 5). 이미 MySQL 에 넣은 메시지는 QTmsg 에이전트가 따로 보낸다. 1102 Harold 「지금 발송량 체크해서 진행할까?」에서 나왔다.
- **gc 경고**: `git pull` 출력의 「The last gc run reported … corrupt loose object … failed to run repack」 = 지난 자동 정리가 깨진 객체에 걸려 멈춘 기록(`.git/gc.log`)이다. 이번 pull 이 성공해도 저장소는 손상이다. `git fsck --full --no-dangling` 결과를 끝 20줄로만 보면 규모를 놓친다(1102 = 낱개 2 · 묶음 파일 3 체크섬 어긋남).
- **수리**: 깨진 객체를 하나씩 다시 넣지 않는다 → 옆 폴더에 `git clone --no-checkout` → 로컬 설정(`core.filemode false`)을 옮김 → 새 사본 fsck → 옛 `.git` 은 지우지 않고 옮겨 둔 뒤 새 `.git` 을 넣고 `git reset -q`(색인을 새로 만들어 추적 파일 전부를 다시 읽어 대조 · 서비스 무관). 원인 쪽 기록 = [SERVERS.md](../SERVERS.md) .62 ★1026 메모리 비트 오류 · ★1102.

### 2026-11-02 배포 뒤 확인은 배포의 일부다 — 「배포 끝」은 런북의 마지막 확인 줄을 받은 뒤에만 (비토 관리 API · BUG_HISTORY 1102)
- **사례**: 비토 `routes/agents.js` 배포(16:59) 뒤 `GW_DEPLOY_OK` · 업로드 정리만 보고 콜비서 묶음 작업으로 넘어갔다. 런북 §4 「2~3분 뒤 새 PID ERROR 세기」를 건너뛰었다. 재기동이 다시 시작한 통계 칸 채우기가 120초 시간 초과를 끝없이 반복했고(관제 「집계 중」) Harold 가 17:30 화면으로 먼저 봤다.
- **규칙**: ① 배포 명령은 그 저장소 런북 글자 그대로 · 배포 뒤 확인(새 PID 오류 · health · 화면 · 예민한 문장은 pg_stat_statements 최대 시간)까지 런북의 일부(메모리 `feedback_deploy_strictly_by_runbook` · 절대 원칙 맨 위) ② 그 확인을 받기 전에는 다른 일이 급해도 넘어가지 않는다 ③ 관리 API 로그는 JSON 이 아니라 글줄 → 세는 패턴이 다르다(비토 런북 §4 1102 줄).
- **같은 날 같은 부류**: 긴 SQL(5KB EXPLAIN)을 서버 터미널에 붙여 넣으면 잘려 안 돈다 → 노트북에서 파일로 만들어 scp 로 올린 뒤 `psql < 파일`(비토 런북 §4). Git Bash 진입 = PowerShell `& "C:\Program Files\Git\bin\bash.exe" --login -i` · 런북 65행은 변수를 정한 같은 창에서.

### 2026-11-04 빌드 출력을 `| tail` 로 잘라 보면 실패 종료 코드가 가려진다 — 성공 보고는 그 명령의 종료 코드로 (C101 에이전트 1.7.6)
- **사례**: `node scripts/build-tiers.js --tiers win-modern 2>&1 | tail -5` 의 종료 코드는 tail 의 0 이었다. 실제 빌드는 빌드 PC Node 20 이라 modern 티어 시작 전에 멈췄는데(Node 22 이상 필요 · pkg 6.24) 「빌드 끝」이라 잘못 보고했다가 정정했다.
- **규칙**: ① 성공 판정 = 그 명령 자신의 종료 코드(`; echo "exit=$?"` 를 파이프 없이 붙이거나 `set -o pipefail`) + 산출물 실물(파일 크기 · 해시 · `--version`) ② 출력이 길면 파일로 받은 뒤 끝을 읽는다 ③ 에이전트 modern 빌드 = 그 명령에만 nvm v24.13.0 경로를 앞에 둔다(`PATH="/c/Users/ceo/AppData/Local/nvm/v24.13.0:$PATH"` · `nvm use` 로 기본 판을 바꾸지 않는다) · 빌드는 Codex approve 뒤.

### 2026-11-11 실행하는 대상을 바꾸면 그 대상을 지키는 관문 · 복구 · 배포 뒤 확인도 같은 커밋에 옮긴다 (C124 · R88 · 운영 백엔드 10시간 정지)
- **사고**: 1110 메모리 처방으로 운영이 `dist` 를 직접 실행하게 됐다(그 전에는 `src` 를 ts-node 로). 그날 22:46 서버 빌드가 `dist/routes/billing.js` 에 소스 원문 120줄이 끼어든 판을 냈고(같은 커밋 재빌드는 정상 · 원인 미확인), safe-build 는 app.js · 폴더만 봐서 그대로 끼웠다. 22:47 재시작부터 부팅 실패 → pm2 errored → 다음 날 08:38 까지 정지. 재시작 뒤 online 확인이 없었고, 죽음을 알리는 감시(system-monitor)는 백엔드 안에 있어 같이 죽었다. 정지 중 화면의 재요청이 요청 제한에 걸려 fail2ban 이 사무실 IP 까지 막았다(08:29).
- **보는 순서**: 로그인 실패 → `pm2 describe targetup-backend`(status · restarts) → `pm2 logs --err` 의 첫 오류 줄(파일 · 행) → 판 대조 `diff -rq <깨진 판> <새 판>` → 켜진 뒤에도 특정 PC 만 안 붙으면 fail2ban(`nginx-limit-req`) 차단 목록.
- **규칙**: ① 실행 대상(진입 파일 · 인터프리터 · 산출물 폴더)을 바꾸는 변경은 「그 대상이 깨지면 무엇이 멈추는가 · 무엇이 막는가 · 무엇이 살리는가」를 설계 맨 앞에 적고, 관문 · 자동 복구 · 런북 확인 줄을 같은 커밋에 넣는다 ② 산출물 관문은 「있다 · 크다」가 아니라 **읽히는가**(문법) · **다시 만들어도 같은가**(두 번 빌드)로 본다 ③ 죽음을 알리고 살리는 장치는 그 프로세스 밖에 둔다 ④ 재시작 뒤 online · uptime 을 받기 전에는 다른 일을 시작하지 않는다(1102 교훈 그대로) ⑤ 운영 사이트에 직접 요청하지 않는다(1004 원칙) — 이번 진단에서 curl 로 도달성을 본 것은 원칙 밖이었다 · 서버 안 curl(`--resolve … 127.0.0.1`)과 접속 기록으로 본다.

### 2026-12-24 push 관문은 내 커밋이 아니라 작업 트리 전체를 본다 — push 직전에 다른 세션 편집을 멈춰 둔다 (C207)
- **사례**: C207 push 가 다른 세션의 미커밋 파일 때문에 3건 실패(실 PG 통과 기록 2 · 뿌리 대장 1)로 막혔다. 내 커밋의 시험은 모두 통과한 뒤였다.
- **규칙**: ① push 명령을 드리기 전에 같은 작업 트리에서 코드를 고치는 세션에 「push 가 끝날 때까지 편집 멈춤」을 보내고 답을 받는다 ② 그 뒤에 실 PG 전체를 다시 돌려 통과 기록을 새로 찍는다 ③ 그다음에 push. 순서를 바꾸면 10분짜리 관문을 두 번 돈다.

### 2026-12-24 새 화면이 옛 서버에 보내면 조용히 버려지는 변경 = 화면 빌드를 백엔드 재시작 뒤에 한다 (C207)
- 화면 빌드는 재시작 없이 바로 고객에게 보인다. 보내는 칸 이름을 바꾼 배포에서 화면을 먼저 올리면, 재시작 전까지 새 화면의 저장을 옛 서버가 모르는 칸이라며 버린다(성공으로 보임).
- **규칙**: 배포 전에 「새 화면 + 옛 서버」와 「옛 화면 + 새 서버」를 둘 다 적는다. 한쪽이 조용히 버려지면 그쪽이 생기지 않는 순서를 고르고, 다른 쪽은 409 새로 고침으로 멈추게 한다.

### 2026-12-24 배포 원장의 SQL 블록은 시험이 그대로 돌린다 (C207)
- 머리 = ` ```sql ddl:항목` 또는 ` ```sql dml:항목`(그냥 `sql` 이면 시험 시작이 막힘) · psql 변수(`:이름`)와 BEGIN · COMMIT 을 넣지 않는다 · 한 트랜잭션 = `psql -1` 로 실행하고 잠금 제한은 `SET LOCAL`.
