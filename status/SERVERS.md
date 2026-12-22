# 서버 목록·사양 (자체 인프라 원장)

> **이 문서가 서버 사양·용도·리스크를 소유한다.** 접속 절차·운영 명령은 [OPS.md](OPS.md)가 소유한다(여기 복사 금지).
> 실측 = 2026-08-15. 갱신 시 **측정일을 함께 적는다** — 가동일수·부하는 시점 값이라 날짜 없으면 쓸모가 없다.
> 수집 명령 = §5 (서버마다 그대로 붙여넣으면 같은 형식으로 나온다).

## 1. 한눈에 보기

| | **.62** | **.65** | **.66** | **.58** | **.57** | **.54** |
|---|---|---|---|---|---|---|
| 이름 | invito | invito | invito | invito58 | mmsr3-57-svc-dk | mmsr-qtmsg |
| 용도 | **한줄로 운영** | **비토 게이트웨이** | 사내(그룹웨어 등) | 운영 상시 접속 | 중계 | **중계(현역 트래픽)** |
| 소유 | 우리 | 우리 | 우리 | 우리 | 우리(★1026 정정 · 운영 구성은 강문희) | 우리(★1026 정정) |
| OS | Ubuntu 24.04.3 | 24.04.4 | 24.04 | 24.04.3 | — | **20.04.3** |
| 커널 | 6.8.0-124(142 설치 · 10-11 재부팅 예정) | **6.8.0-142(1006 재부팅)** | 6.8.0-31 | 6.8.0-88 | 5.15.0-71 | **5.4.0-91** |
| CPU | Xeon 6325P 4C/8T | **i7-12700 12C/20T** | i7-10700 8C/16T | Xeon 6325P 4C/8T | i7-10700 8C/16T | i7-10700 8C/16T |
| 메모리(가용) | **62Gi** (46) | 31Gi (29) | 31Gi (29) | 31Gi (24) | 62Gi (56) | 62Gi (35) |
| 스왑 사용 | 1.5Mi | 0B | 0B | 758Mi | 24Mi | **3.8Gi** |
| 디스크 | 분할(§2) 5·2·26% | 899G (3%) | 899G (1%) | 1.9T (35%) | 3.6T (17%) | 937G (55%) |
| 부하(16~20T 기준) | 0.38 | 1.16 | 0.00 | 0.40 | 0.38 | **5.72** |
| 가동일수 | 57일 | 14일 | 15일 | 252일 | **1204일** | **1696일** |
| 환경 | **실물 · HPE ProLiant DL20 Gen11**(0922 DMI) | host/vm | **실물 · ASUS Z490-F**(0922 DMI) | 물리 | **컨테이너** | host/vm |

> ★2026-10-26 Harold 하나로호스팅 「서비스 사용현황」 실물: **.54 · .55 · .56 · .57 · .58 · .59 · .62 · .65 · .66 아홉 대 모두 우리 위탁 서버**(월 호스팅료 = .54 57.2만 · .65 · .66 · .56 · .57 각 16.5만 · .55 13.2만 · .62 · .58 각 11만 · .59 9.9만 = 월 168.3만). 「중계사 소유」는 틀린 기록이었다 — .57 · .54 는 강문희가 중계(게이트웨이) 구성을 올려 운영하는 우리 서버.
> ★1026 실측: .62 메모리 비트 오류 확정(memtester FAILURE 4 · ECC 미동작 · DIMM 4×16GB 제조사 UNKNOWN) · 디스크 TAMMUZ 1.9T **1개(미러 없음)** · .57 = C0112 callsms01_m 하루 약 1.6만 건 실발송 · .66 = 비ECC DDR4 32G · 삼성 870 1T 1개. 경위 · 점검 원문 = [docs/INFRA-62-MEMORY-CRASH.md](../docs/INFRA-62-MEMORY-CRASH.md)(호출어 메모리크래시 · 일지 = memory `project_2026_1025_hanjul03_sigsegv_stall`). ★1101 PG 고객 표 본체 id 1비트 변형(색인은 원값) = [B-1101-5](BUGS.md) · MySQL 보조 인덱스 어긋남 = [B-1101-4](BUGS.md).
> ★1102: .62 에서 비토 에이전트(11:01) · 백엔드(12:02) SIGSEGV(같은 계열 넷째) · 호스팅이 메모리 전체 검사 거절 → **.62 → .57 이전 결정**(완전 거울 + IP 교체 · 설계 = [docs/2026-11-02-server-62-to-57-migration.md](../docs/2026-11-02-server-62-to-57-migration.md)) · ECC 교체 안 함 · 메모리 4장 = 알고 산 서드파티(넥스서버 2/3) → 이전 뒤 넥스서버 부품 보증 청구(박성용) · .57 을 비우는 선행 = 콜비서 이관(같은 문서 §8 · 11-05 설치).
> ★1102 실측(Harold 실행 · C94 배포 pull 때 발견): `targetup-app/.git` fsck = 손상 낱개 객체 2 · 묶음 파일 3개 체크섬 어긋남(출력 끝 20줄만 봄) · 알아본 객체 5 = 옛 판 4(music.wav · rollup 실행 파일 · LoginPage.tsx · uploads xlsx) + 지금 판 1(`marketing/sns/13-all-in-one/music.wav`) · 지금 코드 판 0 · 자동 gc 멈춤(`.git/gc.log`) · 원인 미확인 · **같은 날 수리 끝** = GitHub 새 사본(객체 50,428 · fsck 0)으로 `.git` 교체 · 교체 뒤 추적 파일 전부 GitHub 판과 같음(다른 것 = `packages/sdk-js/package-lock.json` 1 · 교체 전부터) · 옛 `.git` = `/home/administrator/targetup-git-corrupt-1102`(지우기 = Harold).

**자원은 여섯 대 모두 여유롭다.** 부하 최대가 `.54`의 36%, 디스크 최대가 `.54`의 55%다. 성능이 병목인 지점은 현재 없다.

### ★2026-10-06 보안 조치 (.62 · .65 · 특부가 재등록 ⑯ 실측 · Harold 실행)
- **두 서버 공통**: 침입탐지 Suricata 7.0.3(af-packet `eno1` · `copy-mode` 없음 = 탐지 전용 · ET Open 룰 · `/etc/cron.daily/suricata-update` · systemd 드롭인 `suricata.service.d/limits.conf` CPUQuota .62 200% · .65 400% · Nice 10 · IO idle · 로그 주 1회 × 26) · 웹방화벽 ModSecurity 3.0.12 + CRS 3.3.5(`/etc/nginx/conf.d/modsecurity.conf` → `/etc/nginx/modsec/main.conf` · **DetectionOnly** · 감사 로그 `/var/log/nginx/modsec_audit.log` 헤더만) · ClamAV(`/etc/cron.weekly/clamav-scan` · nice/ionice) · AIDE(초기 색인) · auditd · sysstat · acct · pwquality · SSH 드롭인 `sshd_config.d/90-hardening.conf`(MaxAuthTries 3 · X11 no · ClientAliveCountMax 2 · LogLevel VERBOSE) · `sysctl.d/90-hardening.conf`(리다이렉트 · martians · dmesg/kptr · suid_dumpable · **ip_forward 미변경**) · `modprobe.d/90-hardening.conf`(dccp · sctp · rds · tipc · usb-storage) · core dump 차단 · 경고문 · login.defs 90일(신규 계정만). Lynis .62 66→74 · .65 70→76.
- **.65**: 자동 보안 업데이트가 `20auto-upgrades` "0" 으로 꺼져 125건 밀려 있었다 → 일괄 적용 · 재부팅(00:44 · 약 2분 정지 · 직전 10분 발송 0 · 고객 Agent 재접속 확인) · 커널 6.8.0-142 · 자동 업데이트 "1" + `needrestart/conf.d/90-list-only.conf`(자동 재시작 안 함 · 도커 무단 재시작 방지). ops.hanjulgw.com 보안 헤더 5종(`snippets/security-headers.conf` · 원본 `/root/bito-dashboard.bak-20261006`) · `server_tokens off`. **관리 API Node 18.19.1 = 지원 종료**.
- **.62**: 커널 6.8.0-142 설치 · ~~구동은 124(재부팅 대기)~~ → **★1007 재부팅 완료(아래 「★1007 재부팅」)** · 재부팅 전제 = PM2 부팅 자동 기동 · QTmsg 에이전트 기동 정리(아래 리스크 원장 재부팅 공백).
- **TLS 1.0 · 1.1 이 두 서버 모든 도메인에서 실제로 받아진다**(사이트 블록에 1.2+ 를 적어도 `nginx.conf:35` 기본값이 이김 · openssl 실측). Suricata eve 의 TLS 버전으로 24시간 센 뒤 끈다.
- **⑯에 「조치 예정」으로 약속한 날짜**: TLS 1.2+ · fail2ban 로그 26주 = 10-07 / npm 호환 업데이트(fast-xml-parser critical 포함) = 10-09 / .62 재부팅 = 10-11 / 웹방화벽 차단 전환 = 10-13 / 큰 버전 의존성 · Node 20 · 기존 계정 비밀번호 기간 · DB 복원 시험 = 10-31. 원장 = `docs/2026-08-18-transmission-qualification-cert.md` ★1005~06 줄.
- [범위 밖 · 기록만] .62 `sites-enabled` 에 한줄전단 `.bak` 사이트 파일 2개가 같이 실려 있다(`include sites-enabled/*`).
- [범위 밖 · 기록만] .65 재부팅 때 게이트웨이가 DB 컨테이너보다 먼저 떠서 1회 「PostgreSQL 연결 실패」(00:47:03) → systemd 재기동으로 정상(유닛에 도커 · DB 대기 순서가 없다).
- 두 서버 `/etc/issue` 경고문 · `login.defs` 90일은 **새 계정에만** 적용 · 기존 계정 사용기간은 10-31 일정.
- **★10-06 03:00 한줄로 백업 실패 → 같은 날 복구** · 원인 = PG TOAST 색인 `pg_toast.pg_toast_36499_index`(`cdp_webhook_deliveries` · 우커머스 웹훅 5행 · 10-01 생성) 손상 → pg_dump 「missing chunk number 0 for toast value」. **조각 데이터는 실재**(색인 안 쓰고 읽으니 5값 모두 조각 2~3개) → `REINDEX INDEX`(08:3x · lock_timeout 5s) → 깨진 행 0 → 수동 백업 08:48:43 성공 · 59 전송 · 데이터 손실 0. 깨진 시점 = 10-05 03:10~10-06 03:00(그 전 백업 4회는 이 행을 읽고 성공). **원인 미확정** · 어제 보안 작업과 무관 근거 = 지운 패키지는 옛 커널뿐 · DB = 도커 볼륨(백신 검사 범위 밖) · 백신 변경 0 · DB 재시작 0(07-17 이후) · 커널 디스크 오류 0 · OOM 0. 남은 위험 = **`data_checksums` off**(페이지 손상을 DB 가 스스로 못 잡는다) · **SMART 점검 도구 없음** · 소비자 SSD 한 장(리스크 원장 7번).
  - 후속(일정 = 원장 ★1006 상태판 표): ① 전체 색인 무결성 점검(`amcheck` 확장 · `bt_index_check` 전 btree 색인 · 밤) ② `smartmontools` 설치 + `smartctl -a /dev/sda` ③ `pg_checksums --enable` = PG 정지가 필요해 **10-11 .62 재부팅 때 같이** ④ 03:00 실패 파일 `pg_targetup_20261006_030001`(119MB · 덤프 중단본 · 외부 전송 안 됨)은 7일 회전으로 자동 삭제.
  - 백업을 root 로 돌리면 gpg 공개키가 없어 실패한다(키는 administrator 키링) · 수동 실행은 administrator 셸에서 `backup.sh` 직접.

## 2. 서버별 상세

### .62 — 한줄로 운영 (58.227.193.62 / `administrator`)
- **★1114 장비 전환(21:50 ~ 22:15 · Harold 직접)** — 58.227.193.62 는 이제 **새 장비**다: i7-10700 8C/16T · 62GB(삼성 32GB × 2 · ECC 없음) · NVMe 3.6T(Crucial P3 Plus 4TB) `/` 하나 · Ubuntu 24.04.5 · tailnet `invito-2` 100.120.27.78 · SSH 호스트 키 지문 `SHA256:7rnZi5…` · ufw 22 = owner · office 둘. **아래 줄 가운데 하드웨어 · 디스크 분할 · 메모리 고장 관련 서술(HPE DL20 · 제온 6325P · `/home` 1.5T 등)은 옛 장비의 것**이고, 옛 장비는 58.227.193.57 에서 서비스 · 자동 시작이 꺼진 채 1주 보관(tailnet `invito-1` 100.88.72.107). 소프트웨어 구성(도커 4 · pm2 · QTmsg 11 · 비토 에이전트 4 · 포트)은 그대로 옮겨 왔다. 비토 에이전트가 게이트웨이에 붙는 포트 = .65:443 · .65:9443(1114 실측). 실행 기록 · 남은 것 = [미러 런북 §11](../docs/2026-11-11-server-62-to-57-mirror-runbook.md) 1114 줄.
- **★1216 옛 장비(.57 · HP) 점검(Harold root 출력 21:5x)** — 11-18 17:24 부팅 뒤 4주 · 커널 하드웨어 경고 0 · 메모리 62Gi(가용 61) · `/` 6% · `/var` 37% · `/home` 2% · smartctl 없음(디스크 건강 미측정) · 비토 에이전트 넷 · nginx · pm2 = inactive/disabled · 컨테이너 0 · java 0 · node 0 · cron 0(발송 겹침 0) · docker = active/enabled · 남은 것 = 볼륨(`targetup-app_postgres_data` · `targetup_mysqldata` 등 · 11-14 상태) · `targetup-app` · `agent1` · `/opt/bito-agent*` · node 24.24.0 · ufw 22 = owner · office · `temp-harold-tether-1025`(106.101.139.145 · 10-25 임시 줄 · **1216 Harold `ufw delete` 로 지움 → 22 = owner · office 둘만** · .57 은 한줄로 운영과 무관 · 앞으로 미러 서버로 써도 = 운영 기록 대장 대상 아님(Harold 1216 「나중에도 어짜피 미러서버라」)) · 테일스케일 = tailscaled active 인데 자기 노드 `offline`(노트북 목록에도 없음) → 일본 회선에서 들어갈 길 없음 · 재부팅 필요 예 · 보안 업데이트 대기 0. 용도 = .62 가 멈췄을 때 대체 장비 들일 때까지 버티는 대기 서버(Harold 1216).
- **★1216 SSH = 키 + 비밀번호 둘 다(12-01 적용 · .65 도 같음 · 대장 입력안 = `docs/transmission-cert/renewal-202611/운영기록대장_입력안_20261201.md` · 1216 실측 Harold root `sshd -T`)** — `/etc/ssh/sshd_config.d/01-auth-2step.conf` = `AuthenticationMethods publickey,password` · 출발지(테일스케일 · 공인)에 따라 갈리지 않음 · 테일스케일 SSH 꺼짐(`RunSSH false`). 노트북 키 `~/.ssh/id_ed25519`(ceo@BOOK-PNSS0JVS7L)를 ssh 가 알아서 낸 뒤 비밀번호를 묻는다 → **`-o PubkeyAuthentication=no` 를 붙이면 「Permission denied (publickey)」로 끊긴다**(옛 장비 때 쓰던 옵션 · 1216 재현). 테일스케일 접속 = `ssh administrator@100.120.27.78`(1216 21:20 비밀번호로 들어감 확인).
- **★1119 새 장비 백신 확인(신성통상 개인정보보호 점검 증빙 · 박성용 과장 요청)** — ClamAV 1.5.4 · 패턴 날마다 갱신(11-13 ~ 11-18 · 하루 24번 확인) · 주 1회 검사(`/etc/cron.weekly/clamav-scan`)는 옮겨 와 있음. **`clamav-freshclam` 이 부팅 자동 시작에 등록 안 됨(disabled · 11-14 전환 때 손으로 켠 채)** → 1119 Harold `systemctl enable clamav-freshclam`(enabled 확인). .65 는 10-06 부터 enabled · 같은 판 · 같은 갱신. 증빙 캡처 네 장 = Harold PC 다운로드 폴더 `신성통상_백신증빙{1_설치운영,2_자동업데이트}_서버{62,65}_20261119.png`(계정@서버 줄 머리 가림). 업데이트 기록은 `/var/log/clamav/freshclam.log` 이 아니라 `journalctl -u clamav-freshclam` 에 있다(새 장비).
- **★1027 Node 24.22.1**(NodeSource `node_24.x` · 옛 줄 백업 `/root/nodesource.list.bak-20261027`) · npm 11.19.1(의존성 설치 스크립트 = package.json `allowScripts` 만) · 전역 ts-node 10.9.2 · pm2 = 전역 · PM2 앱 = targetup-backend · outreach-render(둘 다 `/usr/bin/ts-node`) · hanjuldm-api(`dist/app.js` · 로그 `~/hanjuldm-app/logs/`) · pm2-logrotate · studio-py(Python) · 자동 보안 갱신 = Ubuntu + NodeSource(`/etc/apt/apt.conf.d/51unattended-upgrades-nodesource`) · 렌더 크롬 = `/opt/hanjul-chrome/156.0.8078.47`(root 소유 · `current` 링크 · AppArmor `hanjul-render-chrome` = 그 경로에만 userns · 샌드박스 필수 · 한줄로 렌더 워커와 한줄전단 API 가 같이 씀 · 설치 = `scripts/install-render-chrome.sh` · 1027) · 보안 감시 cron 08:40(`security-watch.sh`) · 근거 = 보안 설계서 §3-9-1 · §3-9-2
운영 전체가 도는 서버. 디스크가 용도별로 갈려 있다 — `/` 98G(5%) · `/boot` 974M · `/home` 1.5T(2%) · `/var` 295G(26%).
- **도커 4개**: `targetup-mysql`·`targetup-postgres`·`targetup-redis`·`pay-ingest-db`
- **메모리 상위**: mysqld 4.5G · postgres 1.2G · java ×4(각 1G, QTmsg 에이전트) · node 762M
- **포트**: 외부 22·80·443·23388 / 로컬 전용 3306·5432·6379·8555
- **★0922 실물 확인**(DMI · Harold): **HPE ProLiant DL20 Gen11** · `systemd-detect-virt` none · Xeon **6325P** 4C/8T(6300P 계열 최저 SKU) · 62G(DIMM 구성은 iLO에서) · 저장 컨트롤러 = 온보드 SATA AHCI만(NVMe·Smart Array 0) · 그 위 소비자용 TAMMUZ SATA SSD 1장. 섀시는 ECC·iLO 있는 진짜 서버, 낮았던 것은 부품 선택.
- **용량·증설(0922)**: 고객 128만 · PG 4.1G · 1명당 1.9KB 실측 · 계획선 1,000만 · 첫 증설 = PG 전용 DB 분리(D94). **추천 = `.62` 제자리 증설**(DDR5 ECC 128G + 데이터센터용 NVMe 2장 미러 · CPU 8코어 교체는 선택) · `.66`은 다음 단계 PG 대기 서버. 산식·비교·절차 = [FEATURE-INFRA-CAPACITY.md §3-3](../docs/FEATURE-INFRA-CAPACITY.md)
- **★1002 실측 — `.62` 에도 `fail2ban` · `ufw` 가 가동 중**(`systemctl is-active` = active active). 감옥 = `nginx-limit-req`(요청 제한 5번/10분 → 1시간 차단) · `nginx-badbot`. ★1003 실측 정정 = 감옥 3개 · **`sshd` 도 가동**(누적 실패 6,560 · 누적 차단 103). ⚠ SSH 는 비밀번호 로그인 켜짐 · 방화벽 출발지 제한 없음(root 로그인만 막힘). 정상 고객사 IP 가 차단된 사례와 설정·확인 명령 = [OPS §4-3](OPS.md).
- ✅ **DB 바인딩 원칙 준수 실측** — MySQL·PG·Redis 전부 `127.0.0.1`. 랜섬웨어 이후 원칙이 실제로 지켜지고 있다.
- ⚠ **23388 = `pay-ingest-db`(MariaDB) 외부 개방** — 상세 §3.
  - ★2026-12-21 Harold 실측 · 정리: 허용 = .54 · .57(미러 대비 · Harold 「미러링을 하려고」) · .58 · .65 + 그 밖 DROP · **139.150.81.213(옛 게이트웨이 bito-gateway-bench-01 · 7월 시험용) 줄 삭제**(11-24 재부팅 뒤 27일 패킷 0 · Harold 「139 한 줄 빼」) · 소유 = `pay-ingest-fw.service` 한 곳(after.rules 23388 줄 0 실측) · 백업 `pay-ingest-fw.service.bak-20261221` · 지금 규칙에서 `iptables -D` 로 그 한 줄만 뺌(비우는 순간 0) · 뺀 뒤 .54 · .58 · .65 계수기 계속 늘어남(적재 정상) · 바깥 DROP 계수기 0(27일).
- ⚠ **재부팅 시 자동 복구 공백(2026-08-16 실측)** — 도커 4종(DB)은 restart 정책으로 자동 복구되지만, **pm2 3종(systemd 유닛 없음 — dump는 저장돼 있어 `pm2 resurrect` 한 줄로 복원)과 QTmsg 발송 에이전트 11프로세스(0731 21:30 수동 기동 — 자동 기동 장치 전무)는 재부팅 후 수동 기동 필요.** Tomcat은 현재 미가동. 재부팅은 Harold 접속 가능 시간대로만 + 직후 pm2 resurrect·에이전트 기동. 근본 개선(자동 기동 등록)은 별도 과제.
- ⚠ **frontend 빌드 간헐 네이티브 크래시(2026-08-16 저녁 실측)** — 같은 코드·같은 node(1/13 설치 v20.20.0)에서 build:safe가 18:26 Segfault → 재시도 성공 → 18:53 V8 Sweeper Check failed → 18:57 Segfault. 자원 정상(가용 46G·디스크 5%·load 0.4)·pm2 3종 온라인·kern.log에는 우리 세그폴트조차 미기록(판정 채널 침묵). 당시 uptime 59일. **가설 = 메모리 계통 누적(커널/RAM) — 확정 수단은 재부팅 후 관찰, 재발 시 memtest.** atomic 안전망이 매번 dist를 보존해 서비스 영향 0. 운영 프로세스가 아닌 빌드류 대용량 작업에서만 관측됨.

- **★1007 재부팅 (Harold 22:07 · 커널 124 → 142 · 111일 만)** — 실행 순서와 결과(전부 실측):
  - 재부팅 전 = **QTmsg 6번(:9006)이 9/24 09:39 JVM 크래시(`hs_err_pid4130093.log`) 이후 2주 꺼져 있었다** · 8/31 에 이어 같은 6번 두 번째 · 큐 적체 0 · **꺼져도 알림 없음**(과제).
  - 도커 4개 자동 기동 · pm2 = `pm2 resurrect`(administrator) · QTmsg 11개 = 수동 기동(OPS §6-4) · **비토 에이전트 4개 전부 failed** = `/run/vito-agent: No such file or directory`(유닛 마운트 이름공간 · `/run` 은 재부팅 때 비워짐 · 그동안 손으로 만든 폴더로 돌았다) → **`/etc/tmpfiles.d/vito-agent.conf`(`d /run/vito-agent 0755 root root -`) 등록 + `systemd-tmpfiles --create` + 재시작 = 4개 active · 다음 재부팅부터 자동**.
  - **MySQL 이 종료 도중 죽었다**(`free(): invalid size` → `signal 6` · 13:06:18 UTC · 「하드웨어 이상일 수도」 안내) · 재기동 InnoDB 초기화 0.75초 · 오류 기록 없음(복구 세부 줄은 로그 설정상 안 찍혀 정밀 확정 미검증). PostgreSQL = 정상 종료 → 정상 기동(복구 단계 없음).
  - 비토 라인 13·14·15 「시각 지난 100」 4,480건 = **비토엔진 관제 결과 대기 4,480 과 일치 = 결과 대기분**(미발송 아님 · 실패 처리 금지 · OPS §6-4-A 는 QTmsg 전용).
  - 전수 점검(22:26) = 자원 · 서비스 · 도커 재시작 정책 · pm2 · 발송 · 보안 서비스 · nginx 문법 · 백업 예약 이상 없음 · 바깥 실측 = 3000 · 3001 · 9001~9011 · 23388 막힘 · 22 열림.
  - **★1008 커널 메모리 페이지 손상 감지(원인 = 하드웨어 RAM 인지 커널 6.8.0-142 결함인지 미확정) · 하나로호스팅 재부팅(15:5x)** — 15:16:28 `BUG: Bad page state in process node pfn:96d0e3` + `Bad rss-counter state` 2줄(프론트 빌드 node 가 깨진 페이지를 밟음) → 15:17:24~ `soft lockup - CPU#7 stuck`(writeback kworker · 26초→469초) → khugepaged · systemd:1 · nft 줄줄이 `blocked` → **새 로그인 · 새 프로세스 전부 멈춤 · 이미 돌던 웹 · 발송만 살아 있음**. 커널 표시 `Tainted: G B W L`(B = 비정상 페이지). 당시 메모리 64GB 중 13GB · 스왑 0 · THP `madvise` = **부족 · 설정 문제 아님**. DIMM 손상 **미확정** — DL20 Gen11 은 ECC 메모리라 비트 하나 오류는 하드웨어가 고치고 iLO 에 남는다 · 커널은 1007 에 124→142 로 막 바뀌었다 → 확정 순서 = iLO IML 메모리 오류 유무 · 이전 부팅(124)에 같은 커널 기록 유무(참고 신호 = 이것 · 1008 게스 SMSQ_SEND_14 상태값 100→67108964 비트 하나(2^26) · 1007 MySQL 종료 충돌 · QTmsg 6번 JVM 2회 · 빌드 간헐 충돌). OS EDAC 카운터 없음 · ipmitool 없음 → 칩 특정 = **iLO IML**(하나로호스팅 요청). 전체 기록 = .62 `~/boot-prev-1008.log`. 복구 = OPS §6-4-B 순서 그대로(비토 에이전트 4개 저절로 기동 = 1007 tmpfiles 처방 실증 · PG 복구 1.1초 · 결과 대기 3,720 = 관제 3,718 · 유실 0). **교체 전까지 .62 에서 큰 메모리 작업(프론트 빌드) 최소화.**
  - **★1016 재점검(root · Harold 실행)**: 마지막 부팅 = 10-08 15:55(복구 재부팅) 그대로 · 그 뒤 8일 커널 메모리 페이지 손상 · CPU 멈춤 · 하드웨어 메모리 오류 · 프로그램 segfault **0**(걸린 1줄 = 부팅 때 `EDAC MC: Ver: 3.0.0` 안내) · 같은 날 frontend 빌드 뒤에도 0 · QTmsg `hs_err` 10-08 뒤 **0**(기존 2건 = 6번 08-31 · 09-24). 두 건 비교 = 둘 다 `libjvm.so` 안 SIGSEGV 지만 **충돌 지점 · JVM 버전(8u492 → 8u502) · 스레드(GC → VMThread)가 서로 다름** = 같은 결함 반복 근거 없음 · 메모리 의심 유지. **재발 0 은 RAM 정상의 증거가 아니다** — 고쳐진 ECC 오류는 OS 에 안 보인다 → 확정 = iLO IML(하나로호스팅) 그대로. 10-13 업체 회신 「서버 접속정보 포함 지원요청」 → 1016 지원요청 재접수(8/1 이후 IML 메모리 기록 + DIMM 구성 · OS 계정·비밀번호 미제공 · 서버 안 로그는 우리가 추출) · 회신 대기.
  - **★1021 하드웨어 기록 직접 확인(root · Harold 실행 · 하나로호스팅에 OS 접속 정보 안 줌)**: EDAC 메모리 컨트롤러 카운터 없음(`/sys/devices/system/edac/mc` 비어 있음 = 이 CPU 용 EDAC 드라이버 안 올라옴 · 1016 의 「하드웨어 메모리 오류 0」은 OS 가 셀 수단이 없었던 것) · `/dev/ipmi0` 있음 → `apt-get install -y ipmitool`(1021 · 상주 서비스 없음 · 설치 때 needrestart 가 cron 만 재시작 · docker 등은 보류 그대로) · `ipmitool sel` 399건 전체에 memory · ECC · DIMM · correctable · machine check · processor · critical interrupt 줄 **0** · 10/08 15:16 사건 시각 하드웨어 기록 0(15:54 업체 재부팅 기록부터) · `ipmitool sdr type Memory` = **Memory Status ok**. 판정 = 메모리 부품 고장 근거 없음 → 커널 쪽으로 기움(SEL 이 HPE IML 메모리 항목을 전부 담는지는 미검증이나 iLO 메모리 상태 센서 = ok). 새 커널 6.8.0-147 설치돼 대기(지금 142) · 다음 재부팅(업무 외 시간)에 바뀜 · 그 전 전송자격인증 ⑯ 커널 약속 확인. 하나로호스팅 요청 = OS 접속 정보 불필요로 닫음 · 재발하면 그때 IML 내보내기 요청.
  - **★1021 오후 정정 · 「닫음」 철회(Harold 실행 · 오류접수 hpio 대기 2건)**: `SMSQ_SEND_14` 캠페인 6ec6262a(10-18 18:00 · 95,584행) 실측 = 코드가 같은 값을 쓴 행 가운데 3행의 저장 바이트가 비트 단위로 바뀌어 있음. seqno 3613351 `app_etc1` 0x64→0x24(비트 0x40 꺼짐 · 성공 1000 인데 결과가 캠페인에 안 붙어 대기) · 3595591 문안 26바이트 「원」 EC→E0(0x0C 꺼짐 · 깨진 UTF-8 · 엔진 기록 없음 · 상태 100 잔존) · 3629468 문안 172바이트 82→83(0x01 켜짐 · 성공 1000 · 글자 하나 바뀐 채 발송). 1008 같은 테이블 상태값 2^26 사례와 합쳐 3건. iLO SEL 메모리 0건과 충돌 → 원인(메모리 · 디스크·컨트롤러 · 커널) 미확정. ★저녁 Harold 정정 = 업체 OS 접속 요청은 닫음(업체가 칠 OS 명령 = 위 1021 IPMI · EDAC 확인으로 이미 끝) · OS 로 못 하는 것 하나 = 부팅 전 오프라인 메모리 시험 → 커널 147 재부팅 창(업무 외)에 함께.
  - **남은 과제** = ① 메모리 원인 확정(1008 · iLO IML 확인 → 오류 있으면 DIMM 교체 · 없으면 커널 쪽)(신호 = 위 ★1008) → **★1026 memtester 로 메모리 고장 확정 · 지금 = [docs/INFRA-62-MEMORY-CRASH.md](../docs/INFRA-62-MEMORY-CRASH.md)** ② QTmsg 에이전트 감시 알림 ③ ~~pm2~~(★1008 `pm2-administrator.service` 등록 · `pm2 save` · ⚠ 1007 에 넣은 administrator crontab `@reboot … pm2 resurrect` 와 **부팅 기동이 둘** → 귀국 뒤 `crontab -l` 확인 후 crontab 줄 제거 · 1008 재부팅 땐 pm2 가 이미 떠 있었다) · QTmsg 부팅 자동 기동 ④ SSH 비밀번호 로그인 · 접속지 제한 없음 ⑤ `pg_checksums` 는 이번에 안 함 ⑥ 기존 결함 = `cdp_push_subscriptions.is_active` 없는 칸 조회(`source-aware-channel-selector.ts:132` · `unified-customer-profile.ts:154`) · AI Operator 미리보기 날짜 형식 오류(7/2부터 · 숫자 날짜 20260515110000).

- **★1011 귀국 전 전체 점검(.62 · Harold 실행 · 전부 실측)** — 자원(메모리 41G 여유 · 부하 0.9 · 디스크 `/` 5% `/var` 31% `/home` 2%) · 도커 4 · pm2 4 · 비토 에이전트 4 · 보안 7 · QTmsg 11 포트 정상 · 1008 재부팅 뒤 3일 백엔드 SIGSEGV 0 · 커널 메모리 · 하드웨어 경고 0(root) · 백업 03:00 성공 + 59 원격 바이트 일치 · QTmsg 대기열 0 · 인증서 7개 31일+ · nginx 5xx 2건/일. **고침** = 시스템 경보 · 충전 승인 문자 10-09 부터 0통([B-1011-1](BUGS.md) · 배포 `19560965` · 16:41 경보 적재 실측). 남은 과제 = iLO IML(메모리 고장 여부 확정 · 하나로호스팅) · [B-1011-2](BUGS.md).

### .65 — 비토 게이트웨이 (58.227.193.65 / `invito`)
- **★1011 귀국 전 점검** — 부하 0.06 · 메모리 25G 여유 · 디스크 13% · `bito-gateway` · `bito-admin-api` running · 24시간 오류 0 · 커널 경고 0(5일) · 보안 7 active. 같은 날 18·19시 14번 라인 111,362건 = 2시간 안 성공 96% · 9999 1.06%(평소 3.8~7.4%) · 결과 대기 3,307(진행 중).
가장 좋은 CPU에 부하가 낮다. 실사용 트래픽 이관 전이라 여력이 크다.
- **도커 3개**: `bito-bench-postgres`·`bito-agent-bench-mysql`·`bito-bench-redis`
  - ★1011 실측: `bito-agent-bench-mysql` = **9-26 12:13 정상 종료 뒤 꺼져 있음**(재시작 정책 no · 33306 리스너 0 · `/etc/default/bito-gateway` 언급 0) = 게이트웨이 미사용(옛 벤치마크용). 가동 중 = postgres · redis 2개.
  - ⚠ **이름과 달리 `bito-bench-postgres`가 운영 DB다**(★2026-08-25 실측). 호스트에는 postgres가 없다: `/var/run/postgresql` 소켓 부재 · 5432는 이 컨테이너가 `127.0.0.1`로만 공개. 이름만 보고 "시험용"으로 읽으면 접속 경로를 못 찾는다.
  - 접속(비밀번호 불요 · 컨테이너 안 로컬 접속): `docker exec bito-bench-postgres psql -U bito -d bito_gateway`. 호스트에서 `psql -h 127.0.0.1`로 붙으면 `DB_PASS`가 필요하고, 그 값은 root 전용(600) `/etc/default/bito-gateway`에 있다.
- **관리 사이트** = ops.hanjulgw.com(전용 nginx 블록·인증서) → 로컬 4000 Admin API(`bito-admin-api.service`). 관리자 계정·OTP 원장 = `admin_user`(`admin`·`suran` 2개 · 2026-08-25 실측).
  - ⛔ **관리자 OTP를 초기화하는 화면도 API도 없고 백업 코드도 없다.** 폰 교체·분실 시 유일한 길 = `UPDATE admin_user SET totp_enabled=false, totp_secret=NULL, updated_at=NOW() WHERE username='...'` 후 재로그인하면 QR 재발급. **`totp_secret`을 함께 비워야 한다** — 로그인 코드가 새 비밀키를 "비밀키가 빌 때만" 만들어서, 플래그만 내리면 옛 키가 그대로 QR에 실린다(`web/api/server.js` setupRequired 분기). 리셋과 재등록 사이에는 비밀번호만으로 QR 발급까지 도달 가능하니 즉시 이어서 끝낸다.
- **포트**: 외부 22·80·443 · **9090(gRPC, Agent 접속)** · 4404(webhook) / 로컬 33306·4000(Admin API)·5432·6379·9081
  - ⚠ **9090 은 출발지 허용 목록이다**(★0830 실측). ufw `ALLOW IN` 대상 = `58.227.193.62`(한줄로 Agent 3대) + `58.227.193.66`(발송 콘솔 Agent · 0830 추가). 목록에 없는 서버는 `connection refused` 가 아니라 **`i/o timeout`** 으로 막힌다 — 리스너 부재로 오진하기 쉽다.
  - ★**2026-09-24 ufw 실측(Harold `ufw status numbered`)** — 에이전트 포트는 **9443/tcp**(TLS): `.62` · `.66` · `119.193.215.98`(아이티앤 itensms03) ALLOW + `LIMIT Anywhere`(출처 판정은 앱 허용 목록). **ufw 목록에 9090 은 없다**(위 0830 기록과 다름 · 9090 리스너 존재 여부는 미확인). 그 밖 = 80·443 Anywhere · 4404 = 115.138.27.202(owner).
  - ★**SSH(22) 출발지 허용(0924)** = `115.138.27.202`(owner · 집) · `180.226.236.94`(company-admin · 회사) · `106.101.137.84`(temporary harold hotspot · **삭제 예정**). 일본 임시 `122.213.198.74` 는 0924 삭제. ⚠ 휴대폰 데이터 IP 는 재연결 때 바뀐다(0924 같은 날 `106.101.135.212` 로 바뀌어 무용) — 원격 작업용 사전 등록 수단이 못 된다. 휴대폰이 와이파이에 붙은 채 핫스팟을 켜면 그 와이파이 IP 로 나간다(tracert 실측). 삭제 = `ufw delete allow from 106.101.137.84 to any port 22 proto tcp`(root).
- `fail2ban` 가동 중
- 환경변수 = `/etc/default/bito-gateway`(EnvironmentFile) + 유닛 드롭인 3종
- ★1029 관리 API Node = 공식 압축본 `/opt/node-v24.22.1-linux-x64`(sha256 대조) · `bito-admin-api.service.d/40-node24.conf` 가 ExecStart 를 바꾼다 · apt nodejs 18.19.1 은 되돌리기용으로 남김(지우면 drop-in 만 지워 되돌릴 길이 없다) · 관리 API 가 고객 발송 API(`/api/v1`)도 받는다 → 재시작 = 수 초 고객 API 끊김. 경위 = STATUS-FEED C83
- ⚠ **비밀번호 평문 노출** — 상세 §3.

### .66 — 사내 (58.227.193.66)
그룹웨어 등 사내 용도. **부하 0.00**으로 사실상 유휴 — 사양 대비 여력이 가장 크다.
- node·next-server·postgres 구동, 포트 외부 80·443·8080·4000
- **★0922 실측**(Harold): 보드 **ASUS ROG STRIX Z490-F GAMING**(소비자용 · DDR4 4슬롯 · 최대 128G · M.2 2개 · ECC 없음) · i7-10700 16스레드 · RAM 31G(가용 28G) · 디스크 **Samsung SSD 870 931.5G SATA 1장**(13G 사용 · NVMe 없음) · 부하 0.03 · 가동 53일 · NIC `enp3s0` 하나(`drop 40/min`) · 구동 = pm2 `bito-console` + Bito Agent 4개(`bito-agent` + test-97/98/99) + MySQL(127.0.0.1) + PostgreSQL 16(127.0.0.1) + nginx. **한줄로 DB 분리 서버로 재활용 검토 중** = [FEATURE-INFRA-CAPACITY.md §3-2](../docs/FEATURE-INFRA-CAPACITY.md)(RAM 128G + NVMe 2장 · 그 위 것들은 경량 서버로 · Agent 이전 시 `.65` 9090 허용 목록 갱신)
- ★2026-08-30 추가 = **MySQL 8.0.46**(`smsdb` · `bind-address` `127.0.0.1` · 3306·33060 외부 노출 0) + **Bito Agent v1.0.14**(`bito-agent.service` · `/opt/bito-agent` · agentID `bito-agent-01` · 대상 `SMSQ_SEND_13`). 발송 콘솔용 사내 확인 환경이다. 그룹웨어(PostgreSQL·next-server)와 접점 없음. 절차·불변 = `bito-console/docs/OPS.md` §7-6
- ⚠ 커널 `6.8.0-31`로 같은 24.04 계열 중 가장 오래됐다(`.65`는 136). 패치 주기에서 빠져 있다.
- ★1029 Node 실행 판(실측) = 근태 invito-api · web `/opt/node`(링크) → `/opt/node-v22.23.4-linux-x64` · ERP web · api · jobs + 발송 콘솔 앱 · pm2 데몬 = nvm `v24.22.1`(각 유닛 `40-node24.conf` · nvm 기본 판 24.22.1) · CureOPS `/opt/cureops/runtime/node` = 24.22.1. 되돌리기용 옛 판 = nvm 20.11.1 · `/opt/node-v22.23.2-linux-x64` · `/opt/cureops/runtime/node-v24.21.0`. 저장소 판 고정(bito-console engines · Dockerfile · OPS / vito-erp engines · deploy 유닛 / CureOPS setup-runtime.sh)도 1030 에 24.22.1 로 맞춤(Codex approve). 경위 = STATUS-FEED C83

- **★1008 출장 중 접속**: .66 SSH(22)는 바깥 닫힘 · Tailscale 미설치 · **.65 에서는 열림**(`nc -zv 58.227.193.66 22` succeeded) → 노트북에서 `ssh -o PubkeyAuthentication=no -J invito@100.98.116.90 invito@58.227.193.66` · 파일 = `scp -o PubkeyAuthentication=no -J invito@100.98.116.90 <파일> invito@58.227.193.66:~/`(1008 vito-erp 소스 tar 전송 · sha256 일치 확인). 새 출발지 개방 0.

### .58 — invito58 (58.227.193.58)
유일한 **물리 서버**(efivarfs·/dev/sda). 접속자 22명 = 사람이 상시 쓰는 서버.
- ⚠ **스왑 758Mi 사용** — 지금 24Gi가 남는데도 스왑이 나간 건 과거 메모리 압박 흔적. 피크 때 무엇이 먹었는지 확인 가치 있음.
- 브랜드메시지 **미지원 중계**(0814 확인 — 접수 후 5초 뒤 `7421` 거절). ★1007 원인 = 브랜드 모듈 `top_kpm`(KPM)이 **.58 에 없다**(.57 에만 설치).
- **★1007 보안 점검(우리 계정 `mmsr3` · root 없음 = 중계사가 안 줌)** — ① **`portfwd_mysql` 이 `/tmp/go-build…` 임시 실행 파일로 2025-12-10 부터 301일 · 인터넷에 23316 열림 · 붙은 연결 0**(잊힌 시험 프로그램) ② **SSH 52873 인터넷 개방 · fail2ban 꺼짐 · 설정 파일에 비밀번호 로그인 끄는 줄 없음**(실제 적용값은 root 필요) ③ 공용 계정 `mmsr3` 를 사람 · 서버(.56 매일 01:00 자동 접속 · 125.180.94.43) 셋이 같이 씀 ④ 관리 웹 `:16358`(java KAW · 고객사별 발송 현황) **HTTP · 인터넷 개방** ⑤ 자동 보안 업데이트 꺼짐 · 커널 6.8.0-88 · 305일 무재부팅. 바깥 실측 열림 = 16358 · 23316 · 26352(`cms`) · 52873(SSH) · 나머지 12개 막힘.
- **전송자격인증 범위에서 제외된 서버**(Harold) · linkguard 설치 안 함(비토엔진에 설치됨) · **연말 정리 대상**.

### .57 — mmsr3 (중계, 컨테이너)
QtMsg 3.0(`test11/12`)·4.0(`insvc11/12`)·KAW(웹)·ngen(GemTek 문자) 구동.
- ~~카카오/브랜드 트래픽 0 — 0815 실측~~ → **★1007 정정: 브랜드메시지 모듈 `top_kpm`(`odp_kpm1~5` · `~/ngen/kpm/` · 로그 2025-10-30~) 이 .57 에만 있다 = 브랜드는 .57 에서만 나간다**(Harold 「57에서밖에 안 나간다」 · 고객사 큐 `ODP_KPM1~5`).
- ⚠ **1204일 무재부팅 · 커널 2023년** — 상세 §3.
- ★1102 실측: 10월 cms 발송 업체 = C0112 콜비서 하나(선불 · 잔액 7,051,770원 · SMS 459,887 · LMS 0) · 붙은 계정 7(나머지 6 = 연결만 · 발송 0) · .54 → .57 연결 0 · 여미지 계정 없음 → 비우는 길 = 콜비서 이관. kpm(브랜드) 모듈 최근 기록은 미확인 = 비우기 전 확인(이전 설계서 §3-1).

### .54 — mmsr-qtmsg (중계, **현역**)
**실제 트래픽을 지고 있는 서버.** 고객사별 로그가 `~/ngen/cms_mg2/logs/YYYY-MMDD/`에 `_m-deliver`(발송)·`_r-report`(결과)로 쌓인다(27개 파일 = 고객사 단위). `isaekko`·`macaw` 등 우리 아는 이름이 여기 있다.
- java 인스턴스 다수(34xxx·35xxx 포트 대역) + mysqld 1.7G + `portfwd_mysql`(23316)
- **이관 대상** — 여기 붙은 업체들을 우리 게이트웨이(.65)로 옮기는 것이 목표(2026-08-15 Harold).
- ⚠ **가장 위험** — 상세 §3.

## 3. 리스크 원장

| # | 대상 | 내용 | 판단 |
|---|---|---|---|
| 1 | **.54** | **1696일(4.6년) 무재부팅 · 커널 5.4.0-91(2021) · Ubuntu 20.04(지원 종료 구간) · 부하 36%(최고)** | 가장 오래되고·가장 안 껐고·가장 안 고쳐진 서버인데 **실트래픽을 혼자 진다**. 재부팅이 4.6년간 검증된 적 없어, 정전·강제 재시작이 나면 그때 처음 확인하게 된다. 중계사 관리 영역 |
| 2 | **.57** | 1204일 무재부팅 · 커널 2023년 · 컨테이너라 systemd 미응답 | 재부팅 시 자동 기동 여부 미검증. 중계사 관리 영역 |
| 3 | **.62** | ~~`pay-ingest-db` 23388 DOCKER-USER 미적용~~ → **★0820 해소 실측**: DOCKER-USER에 출처 제한 적용돼 있음 — 허용 5(139.150.81.213·.54·.57·.58·**.65 0820 추가**) + 그 외 DROP. `.65` 추가 = PAY 통계 적재 개통(비토 게이트웨이 허브 §10) | **영속화 완료(0820)** — 네 곳(iptables-persistent·crontab·rc.local·after.rules) 전부 비어 있던 것을 실측으로 확인(기존 4규칙도 휘발 상태였다) → `/etc/ufw/after.rules`에 전 규칙 블록 등재 + `ufw reload` 적용 실측. 재부팅 생존 · **★1014 재부팅(10-07 22:07) 뒤 .65 만 끊김 → 10-14 13:18 복구**: 0707 `pay-ingest-fw.service`(systemd · .54·.57·.58·139 만)가 부팅 때 자기 묶음을 체인 **위**에 `-I` 로 넣어 그 DROP 이 after.rules 의 .65 허용(아래 묶음)을 가렸다(0820 영속화 때 이 서비스를 못 봤다 · 소유 두 곳). 서비스를 `-F` 뒤 허용 5(+.65) + DROP 으로 개정(`.service.bak-20261014`) · 리포터가 소급 10일을 스스로 다시 써서 10-08~13 채움 · [B-1014-1](BUGS.md) · 잔여 = after.rules 의 DOCKER-USER 블록 제거(소유 = 서비스 하나) |
| 4 | **.65** | 유닛 드롭인에 **IMC 비밀번호 평문**(`systemctl show`로 일반 사용자도 읽힘), `/etc/default`에 PG 비밀번호 평문 | `/etc/default/bito-gateway`는 0815에 `chmod 600` 적용. 드롭인(`zz-humuson-invito11.conf`)은 미조치 — EnvironmentFile로 이관 필요(재시작 1회) |
| 5 | **.66** | 커널 6.8.0-31(계열 내 최고령) | 사내용이라 급하지 않으나 패치 주기 이탈 신호 |
| 6 | **.58** | 스왑 758Mi 사용 이력 | 과거 메모리 압박. 원인 미확인 |
| 7 | **.62** | **디스크 1장(TAMMUZ SATA SSD 1.9T · 소비자용 · 미러 없음)에 PG·MySQL·Redis·PAY 수집 DB 전부**(0922 `lsblk` 실측) · 0922 IO 대기 11.5%(가져오기 중 · fsync 대기 쪽) | 디스크 하나가 죽으면 네 DB가 같이 멈추고 복구는 백업 체계에 의존. **PG는 DB 분리 서버(D94)로 빠질 예정** · 남는 MySQL(발송 큐)은 그때 다시 판단. 용량 산식·사양·절차 = [FEATURE-INFRA-CAPACITY.md](../docs/FEATURE-INFRA-CAPACITY.md) |

**정리된 것(0815)** — `sales@139.150.81.213`(옛 게이트웨이 잔여 계정) 삭제 완료 / `sales@58.227.193.65` 신설(PAY 적재용) / `/etc/default/bito-gateway` 권한 600.

## 4. 계정·경로 메모

- **★1006 한국모바일인증 암호화 모듈** = .62 `/home/administrator/kmc/KmcCrypto`(저장소 밖 · `700 administrator` · 지문 `2ff1e68a…92b064d` · 고객사 ID `IVTT1001` 전용 = 열쇠가 든 파일 · 원본 = 대표 PC `Downloads/(주)인비토 IVTT1001.zip`) · `.env` `KMC_CP_ID` · `KMC_URL_CODE` · `KMC_CRYPTO_PATH` · 서버 이전 · 재설치 때 함께 옮긴다. 서버 → KMC `117.52.81.52:443` 1006 확인.
- **★1006~ 출장 기간 사설 원격 접속망(Tailscale · 귀국 뒤 되돌림)**: .65 = 다시 켬(19:46:48 · 10-03 에 끈 것) · .62 = 새로 설치(1.102.5 · 19:52) + ufw `trip-tailscale-ssh`(tailscale0 · 대표 노트북 100.116.151.70 → 22 만) · 관리 콘솔 접근 규칙 = 노트북 · 휴대폰 → 두 서버 `tcp:22` 만. 접속 = .62 `administrator@100.88.72.107` · .65 `invito@100.98.116.90`(1006 로그인 확인). 근거 = 제출 문서 3.1 §6 · 대장 입력안 `docs/transmission-cert/resubmit-1006/운영기록대장_입력안_20261006.md` · 메모리 「일본출장 서버 접속」.

- **PAY 수집 DB** = `.62`의 `pay-ingest-db`(MariaDB, 포트 23388, DB `sales`). 쓰기 계정 `sales`는 **IP 제한**: `.54`·`.57`·`.58`(중계) + `.65`(비토 게이트웨이, 0815 신설). 읽기는 `hanjul_ro`·`paystats`(도커 내부 `172.%`).
- **게이트웨이 → PAY 적재** = `.65`가 `.62:23388`로 밀어 넣는다(`GW_PAY_STATS_DSN`). SysId `65`. 상세 = [FEATURE-BITO-GATEWAY.md](../docs/FEATURE-BITO-GATEWAY.md).
- **Agent → GW** = `.62`(에이전트 3대) → `.65:9090` gRPC.

## 5. 수집 명령 (서버마다 그대로)

```bash
echo "========== $(hostname) / $(hostname -I 2>/dev/null | awk '{print $1}') =========="; grep PRETTY /etc/os-release 2>/dev/null | cut -d'"' -f2; echo "kernel : $(uname -r)"; { [ -f /.dockerenv ] && echo "env    : container"; } || echo "env    : host/vm"; echo "--- CPU ---"; lscpu | grep -E "^(Model name|CPU\(s\)|Core\(s\) per socket|Socket\(s\)|Thread\(s\) per core)"; echo "--- MEM/SWAP ---"; free -h | head -3; echo "--- DISK ---"; df -hT -x tmpfs -x devtmpfs -x efivarfs 2>/dev/null | head -8; echo "--- LOAD / UPTIME / USERS ---"; uptime; echo "--- TOP MEM (RSS KB) ---"; ps -eo comm,rss --sort=-rss | head -8; echo "--- LISTEN PORTS ---"; { ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null; } | awk 'NR>1{print $4, $NF}' | sort -u | head -15; echo "--- DOCKER ---"; docker ps --format '{{.Names}}\t{{.Status}}' 2>/dev/null | head -8 || echo "(none/no-perm)"
```

사양만이 아니라 **메모리 상위 프로세스·리스닝 포트·도커 목록**을 함께 받는다 — "이 서버가 무엇을 하는가"가 있어야 장애 때 판단이 된다. `ss`·`docker`가 비면 `sudo`로 재실행한다.
