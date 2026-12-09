# .62 → .57 완전 미러 · IP 맞바꾸기 실행 원장 · 1111

> 이 문서가 소유 = 미러 대상 전수 목록 · 수집 명령과 결과 · Harold 질문 · 새 .57 인수 점검 · 같은 판 세팅 · 복사와 검증 · 전환(IP) 순서 · 되돌리기 · 전환 뒤 확인 · 실측 기록.
> 배경 · 결정 이유 · 하드웨어 비교 = [이전 설계서](2026-11-02-server-62-to-57-migration.md)(1102) · .62 메모리 사건 = [INFRA-62-MEMORY-CRASH.md](INFRA-62-MEMORY-CRASH.md) · 서버 사양 = [SERVERS.md](../status/SERVERS.md) · 운영 명령 = [OPS.md](../status/OPS.md).
> 상태(1111 21:xx) = 하나로호스팅이 오늘 22:00 이전 .57 포맷 · OS 설치 시작(Harold 전화) · .62 목록 수집 시작 전.

## §0 원칙

1. **완전 거울 = .62 와 diff 0.** 패키지 판 · 설정 파일 · 데이터 바이트 · 서비스 켜짐 상태 · 사용자 uid/gid · 경로가 같다. 다른 것은 §2 「일부러 다름」 표에 적은 것뿐이다.
2. **명령은 그 시각에 한 단계씩.** 서버 · 발송을 멈추는 명령은 전환 시각에만 낸다. 블록마다 실행 위치 · 계정을 붙인다(`▶ 실행 위치: .62 · administrator` / `root 셸`).
3. **비밀값을 화면에 내지 않는다.** env · 드롭인 · crontab 은 값 자리를 가려서 본다. 파일은 통째로 복사하고 열어 보지 않는다.
4. **검증은 크기가 아니라 해시.** .62 메모리가 고장이라 복사 중 비트가 바뀌어도 크기는 같다(INFRA §8-2). 정적 파일 = 온라인 단계에서 해시 대조 · DB 볼륨 = 멈춘 뒤 마지막 복사 다음 해시 대조.
5. **언제든 살아 있는 접속 하나.** KVM 없음(하나로호스팅 1111). IP 는 「새 IP 더함 → 새 IP 로 다시 접속 → 옛 IP 뺌」 두 단계로만 바꾼다.
6. **.62 는 끄지 않고 .57 IP 를 받는다**(하나로호스팅 순서). 그래서 전환 전에 .62 의 모든 서비스를 멈추는 것에 더해 **자동 시작까지 끈다**(같은 에이전트 ID 두 대 · .59 백업 두 번 방지).

## §1 확정 사실 (실측)

| 항목 | 값 | 출처 |
|---|---|---|
| .62 하드웨어 | HPE DL20 Gen11 · Xeon 6325P 4C/8T · 62Gi(비 ECC 동작 · 메모리 고장 확정) · SATA SSD 1.9T 1장 | SERVERS · INFRA |
| .62 분할 | `/` sda5 98G(5.0G 사용) · `/var` sda4 295G(92G) · `/home` sda6 1.5T(27G) · `/boot` | 1111 `df` |
| .62 부하 | 1111 20:44 = 가동 34일 · load 1.7~2.0 · 메모리 사용 23Gi · 가용 39Gi | 1111 |
| .62 PG 손상 | 1111 09:05~09:29 `customers_pkey` PANIC 13 → REINDEX · 같은 날 amcheck 전체 · 손상 6곳 고침 · 그 뒤 PANIC 0(20:44 기준) | INFRA §2 · 1111 |
| 도커 볼륨 | `targetup_mysqldata` 74.9GB · `targetup_pgdata` 8.347GB · `targetup_redisdata` 39KB · 이름 없는 볼륨 `3089db10…` 61MB(쓰는 컨테이너 0) · `targetup-app_*` 셋 0B(옛 이름) | 1111 `docker system df -v` |
| MySQL 내역 | smsdb 46G · binlog 17G(1.1G 파일 여럿) · slow log `c7e7721f1518-slow.log` 7.1G · 나머지 약 5G | 1111 |
| PG 큰 표 | customers 2,445MB · purchases 1,472MB · campaign_send_staging 560MB · cdp_customer_predictions 448MB | 1111 |
| /home/administrator | targetup-app 7.8G · backups 8.8G · backups-archive 1.6G · hanjuldm-app 859M · targetup-git-corrupt-1102 601M · rembg-venv 501M · mms-images 423M · agent4~9 각 125~290M · pay-ingest-data 137M · (그 밖 agent1~3 · 10 · 11 · kmc 등 작음) | 1111 `du` |
| /opt | hanjul-chrome 403M · bito-agent ×4 · bito-watchdog · containerd | 1111 · 설계서 §1 |
| pm2 | targetup-backend(재시작 47 · 1111 아침 PANIC 14 + 배포) · outreach-render · hanjuldm-api · studio-py · 모듈 pm2-logrotate · 부팅 기동 = `pm2-administrator.service`(1008) + administrator crontab `@reboot … pm2 resurrect`(1007 · 둘 중복 · 확인 필요) | 1111 · SERVERS |
| QTmsg | 에이전트 11개 `/home/administrator/agent1~11/` · java 8 · 관리 포트 9001~9011 · 중계 .58:26352 bind · **자동 기동 장치 없음(손으로 켬)** · 1007 기준 QTmsg 경로 발송 0 | OPS §6-2 · §6-4-B |
| 비토 에이전트 | 4대 = `bito-agent` · `-hanjul02` · `-hanjul03` · `-hanjul-04` (systemd · `/opt/bito-agent*`) · 감시 = `bito-agent-watchdog.timer` · `/run/vito-agent` = `/etc/tmpfiles.d/vito-agent.conf` | OPS · SERVERS ★1007 |
| 백엔드 감시 | C124 `scripts/backend-watchdog.js` cron 1분 · `safe-build.sh` flock · `.installed` 표식 | C124 |
| cron(administrator) | backup.sh(03:00) · backup-monitor.sh · monitor-dist.sh · security-watch.sh(08:40) · (C124 감시 줄 · @reboot 줄 = 수집으로 확인) | 설계서 §1 · 보안 장부 |
| 백업 | 03:00 PG · MySQL → GPG 암호화 → .59 `backup@58.227.193.59:27616` · 키 `/home/administrator/.ssh/id_rsa_backup` · 설정 `/home/administrator/backups/.env` · 복구 = Harold 실측(1111 확인) | OPS §10 |
| nginx | 사이트 = targetup(hanjul.ai) · targetup-company(sys.hanjullo.com) · targetup-app(app.hanjul.ai · **sites-enabled 쪽이 사본** · 심볼릭 아님) · hanjul-flyer · hlj · 옛 백업 셋 · ModSecurity · `/etc/nginx/conf.d/00-security.conf` 요청 제한 | OPS §4 · 설계서 §1 |
| 보안 | fail2ban 감옥 3(nginx-limit-req · nginx-badbot · sshd) · ufw · SSH 비밀번호 로그인 허용 · root 로그인 막힘 · 바깥 열림 = 22 · 80 · 443 · 23388(PAY · 허용 5) | SERVERS · 보안 설계서 §3-9 |
| PAY 수집 | `pay-ingest-db`(MariaDB 10.11) `-p 23388:3306` · 데이터 `/home/administrator/pay-ingest-data` · 방화벽 = `/etc/systemd/system/pay-ingest-fw.service`(DOCKER-USER 허용 5 = .54 · .57 · .58 · .65 · 139.150.81.213) | OPS §1-3 |
| 렌더 크롬 | `/opt/hanjul-chrome/156.0.8078.47`(root · `current` 링크) · AppArmor `hanjul-render-chrome` · 샌드박스 필수 | SERVERS · 보안 장부 1 |
| KMC 본인인증 | `/home/administrator/kmc/KmcCrypto`(700 · 열쇠 든 파일) · `.env` `KMC_*` | SERVERS |
| Node | 24.22.x(NodeSource `node_24.x` · 1027 24.22.1 · 설계서 1102 24.22.2 → 수집으로 확정) · 전역 ts-node 10.9.2 · pm2 전역 · 자동 보안 갱신 `/etc/apt/apt.conf.d/51unattended-upgrades-nodesource` | SERVERS |
| 그 밖 | ipmitool(1021 설치 · HPE 전용 · .57 불필요) · tailscale(1006 출장용 · 노트북 → 22) · `/usr/local/bin/ops-alert` | SERVERS · 설계서 |
| .57 | 어드밴텍 산업용 PC · i7-10700 8C/16T · 62GB · NVMe 3.6T 1장 · 지금 = 컨테이너(Ubuntu 23.04) · 1111 21:xx 포맷 · Ubuntu 24.04.3 설치(하나로호스팅) | 설계서 §1 |
| 하나로호스팅 답 | IP 이전 = 우리가 직접(스위치 작업 없음 · 날짜만 통보) · 순서 = .62 → .63(임시) · .57 → .62 · .63 → .57 · KVM 불가 · 막히면 연락 = 재부팅 · 랜선 확인(김효식 · 기술부 02-6207-8862) | 1111 20:50 |
| 같은 대역 전송 속도 | 110MB/s(.57 → .59 scp 9.4GB 85초) | 1111 |
| 1차 복사 추정 | 약 111GB ÷ 110MB/s ≈ 20분(.62 디스크 읽기 속도 미측정) | 1111 계산 |
| 080 수신거부 | 나래인터넷이 `https://app.hanjul.ai/api/unsubscribes/080callback?cid=…&fr=…` 를 GET 으로 부른다 · 출처 IP 121.156.104.161~165 · 183.98.207.13(nginx 허용 목록) · **나래 쪽 조회 API 없음**(끊긴 동안 들어온 거부를 나중에 받아 올 길이 없음 · 재시도 여부 미확인) | OPS §9 |
| 비토 에이전트 멈춤 · 다시 켬 | `systemctl stop`(SIGTERM) = **무손실 정지**: 새 집기 · 보내기를 닫고 → 보낸 것 · 결과 수신 · 결과 확인을 끝까지 처리 → 고객 DB 쓰기 0 · 저널 · 결과 커서를 디스크에 확정 → 게이트웨이 연결 닫음. 다시 켜면 게이트웨이에 쌓인 결과부터 이어 받는다. 정지 중 실패하면 안전 정지 상태로 끝난다 | bito `AGENT_MANUAL.md` §16 · `cmd/agent/main.go:517` |
| 게이트웨이 접속 관문 | 에이전트 계정별 허용 IP(`agent_account.allowed_ips`) · 인증은 TCP 가 붙은 뒤 거부되는 꼴. **doctor(진단)는 인증을 시도해 운영 중인 세션을 대체한다 → .62 에이전트가 도는 동안 .57 에서 에이전트 start · doctor 금지** | bito `CUSTOMER_MIGRATION_RUNBOOK.md` |
| 비토 에이전트 기계 결속 | 에이전트 코드(`internal/agent`)에 machine-id · hostname · MAC 을 쓰는 곳 0 → 설정 · 인증 파일을 옮기면 같은 에이전트로 붙는다(코드 grep 1111 · 실제 접속은 전환 때 실측) | bito-gateway grep |

## §2 미러 대상 전수 목록

상태 칸: `기록` = 문서 기록뿐 · `수집` = §3 명령으로 확인함 · `세팅` = .57 에 넣음 · `검증` = 해시 · diff 0.

### §2-1 데이터 (복사 · 2차 복사 대상)

| # | 대상 | .62 위치 | 크기 | 1차(켠 채) | 마지막(멈춘 뒤) | 검증 | 상태 |
|---|---|---|---|---|---|---|---|
| D1 | MySQL 볼륨 | `/var/lib/docker/volumes/targetup_mysqldata` | 74.9G | rsync | rsync(멈춘 뒤) | 해시 · 컨테이너 기동 · 표 행 수 대조 | 기록 |
| D2 | PG 볼륨 | `/var/lib/docker/volumes/targetup_pgdata` | 8.3G | rsync | rsync | 해시 · 기동 · 행 수 대조 | 기록 |
| D3 | Redis 볼륨 | `targetup_redisdata` | 39KB | rsync | rsync | 해시 · 키 수 | 기록 |
| D4 | PAY 수집 데이터 | `/home/administrator/pay-ingest-data` | 137M | rsync | rsync | 해시 · 행 수 | 기록 |
| D5 | 이름 없는 볼륨 `3089db10…` | 도커 볼륨 | 61M | rsync(쓰는 곳 0 · 그대로 둠) | — | 해시 | 기록 |
| D6 | 비토 에이전트 상태 | `/opt/bito-agent*/data` 등(저널 · 커서) | 수집 | rsync | rsync | 해시 | 기록 |
| D7 | QTmsg 에이전트 | `/home/administrator/agent1~11` | 약 1.5G | rsync | rsync | 해시 | 기록 |
| D8 | 업로드 · 이미지 | `mms-images` · targetup-app 안 업로드 폴더(수집) | 423M+ | rsync | rsync | 해시 | 기록 |
| D9 | 백업 폴더 | `backups` · `backups-archive` | 10.4G | rsync | rsync | 해시 | 기록 |
| D10 | 앱 | `targetup-app`(.git · .env · dist · node_modules 포함) · `hanjuldm-app` | 8.7G | rsync | rsync | 해시 | 기록 |
| D11 | 파이썬 환경 | `rembg-venv` | 501M | rsync(경로 같아야 동작) | — | 해시 · studio-py 기동 | 기록 |
| D12 | KMC 모듈 | `/home/administrator/kmc` | 작음 | rsync(700 유지) | — | 해시 · 권한 | 기록 |
| D13 | 렌더 크롬 | `/opt/hanjul-chrome` | 403M | rsync(root 소유 유지) | — | 해시 · 샌드박스 렌더 1회 | 기록 |
| D14 | **/home/administrator 통째**(위 D4 · D7~D12 · D16 포함 · `.ssh` · `.pm2` · `.gnupg` · `.u2net` · 셸 설정 · 진단 파일 · root · uid 999 소유 파일까지) | `/home/administrator` | 27G | rsync | rsync | 해시 · 목록 diff 0 | 수집(C2) |
| D16 | compose 폴더 | `/home/administrator/targetup`(PG · Redis 의 compose 작업 폴더 · C1 1111) | 수집 | rsync | — | 해시 | 수집 |
| D17 | root 홈 | `/root`(옛 설정 사본 · 작업 파일 · 크기 C7) | 수집 | rsync | — | 목록 diff 0 | C7 |
| D18 | 웹 루트(홈 밖에 있으면) | nginx `root` · `alias` 가 가리키는 폴더 중 /home 밖(C7) | 수집 | rsync | rsync | 해시 | C7 |
| D15 | **제외** | `targetup-git-corrupt-1102`(손상 .git 사본 · INFRA §8-7 지울 대상) | 601M | 안 함 | — | — | Q5 |

### §2-2 시스템 설정 (root · 파일째 복사 · 열어 보지 않음)

| # | 대상 | 위치 | 비고 | 상태 |
|---|---|---|---|---|
| S1 | nginx | `/etc/nginx` 통째(sites-available · sites-enabled 사본 · conf.d · modules · ModSecurity 설정) | sites-enabled/targetup-app 은 사본 → 통째 복사로 그대로 | 기록 |
| S2 | 인증서 | `/etc/letsencrypt` 통째(live · archive · renewal · accounts) | 갱신 = certbot.timer | 기록 |
| S3 | ModSecurity | `/etc/modsecurity` 등(수집) | | 기록 |
| S4 | fail2ban | `/etc/fail2ban`(jail.d/nginx.local 등) | | 기록 |
| S5 | ufw | `/etc/ufw` 통째 + `ufw enable` 상태 | | 기록 |
| S6 | iptables 고정 규칙 | SERVERS §3 「네 곳」(iptables-persistent · crontab · rc.local · after.rules) → 수집으로 위치 확정 | | 기록 |
| S7 | systemd 유닛 · 드롭인 | `/etc/systemd/system/` 의 bito-agent*(4) · bito-agent-watchdog.service/.timer · pay-ingest-fw.service · pm2-administrator.service · *.d 드롭인 | Environment 값은 화면에 안 냄 | 기록 |
| S8 | tmpfiles | `/etc/tmpfiles.d/vito-agent.conf` | 없으면 재부팅 뒤 비토 에이전트 실패(1007) | 기록 |
| S9 | 비토 env | `/etc/bito-*.env` | 600 유지 | 기록 |
| S10 | 경보 | `/usr/local/bin/ops-alert` | | 기록 |
| S11 | AppArmor | `/etc/apparmor.d/hanjul-render-chrome`(이름 수집으로 확정) | 크롬 경로에만 userns | 기록 |
| S12 | apt | `/etc/apt/sources.list.d/*` · `/etc/apt/keyrings` · `/usr/share/keyrings` 해당 키 · `/etc/apt/apt.conf.d/51unattended-upgrades-nodesource` | NodeSource · docker · tailscale 등 | 기록 |
| S13 | 커널 값 | `/etc/sysctl.d/*` · `/etc/security/limits.d/*` | | 기록 |
| S14 | 로그 | `/etc/logrotate.d/*` · `/etc/systemd/journald.conf(.d)` | | 기록 |
| S15 | cron | `/etc/cron.d/*` · root crontab · administrator crontab | 세팅 때는 **넣되 꺼 둠**(§6 T6) | 기록 |
| S16 | SSH | `/etc/ssh/ssh_host_*`(호스트 키 = 접속 경고 0) · `sshd_config(.d)` | Q2 · §2-4 | 기록 |
| S17 | 호스트 | `/etc/hostname`(invito) · `/etc/hosts` · 시간대 Asia/Seoul · 로캘 · 스왑 크기 | | 기록 |
| S18 | 도커 | `/etc/docker/daemon.json`(1026 = 없음) · 컴포즈 파일 위치(수집) · 네트워크 | | 기록 |
| S19 | 사용자 | administrator uid · gid · 그룹(docker 등) · 셸 | .62 와 같은 숫자로 만든다(파일 소유 그대로) | 수집(C2) |
| S20 | suricata(침입 탐지) | `/etc/suricata` · `suricata.service.d` 드롭인 · 규칙 갱신 방식(C4) | 패키지 + 설정 통째 | 수집(C3) |
| S21 | clamav | `/etc/clamav`(freshclam) | 패키지 + 설정 통째 | 수집(C3) |
| S23 | suricata 규칙 | `/var/lib/suricata`(suricata-update 가 받은 규칙) | 통째 또는 .57 에서 suricata-update 1회 | C7 |
| S24 | 부팅 인자 · 글꼴 · snap · 다른 사용자 · sudoers.d | `/etc/default/grub` · `/proc/cmdline` · `/usr/local/share/fonts` 등 · `snap list` · uid 1000 이상 사용자 · `/etc/sudoers.d` | 다른 것이 있으면 같게 | C7 |
| S22 | 그 밖 우리 손 /etc | sysctl `90-hardening.conf` · `99-sysctl.conf` · limits `90-nocore.conf` · AppArmor `local/` · `/etc/bito-ops-alert.env` · `/etc/bito-watchdog.env` | 파일째 | 수집(C3) |

### §2-3 패키지 · 런타임 (같은 판)

| # | 대상 | .62 판 | .57 에 맞추는 법 | 상태 |
|---|---|---|---|---|
| P1 | OS 패키지 | `apt-mark showmanual` 목록 · `dpkg-query` 판 목록 | 같은 목록 설치(Q6 = 보안 업데이트 판 처리) | 기록 |
| P2 | Node · npm | **v24.22.2 · 11.19.1** | NodeSource 같은 판 고정 설치 | 수집 |
| P3 | ts-node · pm2 · pm2-logrotate | **ts-node 10.9.2 · pm2 6.0.14** | npm 전역 같은 판 · logrotate 설정 같은 값(C2) | 수집 |
| P4 | Java(QTmsg) | **OpenJDK 1.8.0_512** | 같은 계열 설치 | 수집 |
| P5 | Python(studio-py) | **3.12.3**(시스템 = venv) | 24.04 기본 파이썬 같은 판 | 수집 |
| P6 | 도커 엔진 · compose | **29.2.1 · v5.0.2** | 같은 판 | 수집 |
| P7 | 도커 이미지 | 태그 postgres:15 · mysql:8.4 · mariadb:10.11 · redis:7-alpine(설계서 1102 판 = 15.15 · 8.4.8 · 10.11.18 · 7.4.7) | **저장소 digest 로 고정 pull**(C1-보충) | 수집 중 |
| P9 | 손으로 넣은 글꼴 | `/usr/local/share/fonts`(Noto Sans CJK HK · JP · KR · SC · TC · Mono · C7) | 통째 복사 → `fc-cache -f` → `fc-list :lang=ko` 가 .62 와 같음 | 수집(C7) |
| P8 | 그 밖 | gpg(백업 암호화) · certbot · fail2ban · nginx · ModSecurity · cron · tailscale(Q3) · arping(전환용 · 새로) · memtester · smartmontools(점검용 · 새로) | | 기록 |

### §2-4 일부러 다름 (Harold 확인)

| # | 무엇 | .62 | .57 | 이유 | 결정 |
|---|---|---|---|---|---|
| X1 | SSH 로그인 | 비밀번호 허용 | 키만 | 보안 장부 4번을 처음부터 닫음 | Q2 |
| X2 | OS 보안 업데이트 | 대기 99건(보안 3 · 1027) | 최신 | 보안 장부 3번 | Q6 |
| X3 | ipmitool | 있음(HPE) | 안 넣음 | .57 은 IPMI 없는 산업용 PC | — |
| X4 | 손상 .git 사본 | 있음 | 안 넣음 | D15 | Q5 |
| X5 | 커널 | 6.8.0-142 구동 | 24.04.3 설치 판 | 새 설치 | — |
| X6 | 스왑 | 분할 /dev/sda3 16G | **분할 nvme0n1p3 32G**(하나로호스팅 · 1111 실측) | 스왑은 클수록 손해 없음 · 크기만 다름 | 확정 |
| X11 | 디스크 분할 | `/` 98G · `/var` 295G · `/home` 1.5T 따로 | **NVMe 3.6T = /boot/efi 1G(vfat) · /boot 1G · 스왑 32G · `/` 3.6T 하나(ext4 · 여유 3.4T)**(1111 실측) | 경로가 같아 앱 · 도커 설정은 그대로 · 다른 점 = 한 칸이 차면 다른 칸까지 영향이 갈 수 있는지(나눠져 있지 않으면 로그 · 도커가 `/` 를 채울 수 있음 · 3TB 라 여유 큼) | 확정(Harold) |
| X13 | uid 1000 계정 | administrator | 받을 때 `usomsms`(하나로호스팅) → **이름을 administrator 로 바꾼다**(uid 1000 · 비밀번호 그대로 · 홈 /home/administrator · 설명 invito) · 그 계정으로 로그인한 세션이 남아 있으면 이름을 못 바꾸므로 순서 = T1 | 복사한 파일 주인이 숫자 1000 = administrator 로 맞아야 함 | Harold 승낙(호스트 이름과 함께 「변경 가능하면 그렇게」) |
| X12 | 디스크 | SATA SSD 1.9T 1장 | **SSD 3TB(설치) + SSD 1TB(마운트 안 함)** · RAID1 불가(하나로호스팅) | 디스크 1장 = 이중화 없음은 .62 와 같음 · 1TB 는 나중에 `/backup`(로컬 백업) 후보 · 이전 범위 밖 | 확정(Harold) |
| X10 | AIDE 검사 기준 DB | .62 의 파일 기준 | .57 은 세팅 끝난 뒤 새로 만듦(`aideinit`) · 전환 뒤 한 번 더 | 옮기면 새 서버 파일 전부가 「바뀜」으로 나옴 | — |
| X9 | /var/log | 그 서버 기록 | `.57:/var/log-from-62/` 로 따로(섞지 않음) | 새 서버 기록과 옛 기록을 가르려고 · 3.4G | — |
| X7 | ufw 22 허용 | IP 셋(owner · office · tether) | IP 둘(owner 115.138.27.202 · office 180.226.236.94) + tailscale | 테더링 = 1025 임시 · 통신사 공용 주소 | Q11 = 뺀다 |
| X8 | tailscale 기기 | `invito-1` 100.88.72.107 | 새 기기(새 tailnet IP · 이름) | 상태 파일 복사 = 두 대가 같은 신원 · 금지 | Q3 = 필수 |

### §2-5 바깥 연결 (IP 그대로라 바뀌지 않아야 함 · 전환 뒤 확인만)

| # | 연결 | 기대는 것 | 전환 뒤 확인 |
|---|---|---|---|
| E1 | 도메인(hanjul.ai · app.hanjul.ai · sys.hanjullo.com · 전단 · hlj) | DNS → 58.227.193.62 | 웹 · API · 로그인 OTP |
| E2 | 비토 게이트웨이(.65:9090) | 출발 IP .62 허용 | 에이전트 4대 폴링 줄 · `ip route get 58.227.193.65` src = .62 |
| E3 | QTmsg 중계(.58:26352) | 에이전트 ID bind · 출발 IP | bind ack 로그 |
| E4 | PAY 수집(.54 · .58 · .65 → 23388) | 들어오는 IP .62 | 적재 `mins_ago` |
| E5 | .59 백업 | .59 ufw 27616 출발 IP .62 | 손 백업 1회 · 원격 목록 |
| E6 | KMC · 결제 · 080 · 알림톡 | 상대 허용 목록 .62(있다면) | 본인인증 1회 · 080 콜백 접근 기록 |
| E7 | 싱크에이전트 | `https://hanjul.ai` · 인증키 DB | 에이전트별 마지막 동기화 시각 |
| E8 | 외부 API(AI 등) | 키 · 출발 IP 제한 없음 | 생성 1회 |
| E9 | **080 수신거부 콜백(나래)** | 끊긴 동안 들어온 거부는 받아 올 API 가 없다 | 끊긴 동안 nginx 가 받은 콜백 줄(접근 기록에 cid · fr 가 남음)을 전환 뒤 새 서버에 다시 부름 · §8-2 · §8-4 · §8-6 |
| E10 | 결제 대행사 알림 · 쇼핑몰 웹훅(POST) | 본문은 접근 기록에 안 남음 | 전환 뒤 끊긴 시간대의 결제 · 웹훅을 상대 관리 화면과 대조 |
| E11 | 짧은 주소(`/c/`) 클릭 · SDK 이벤트 | 끊긴 동안 실패 | 밤 창으로 줄임 · 회복 불가(기록만) |
| E12 | 메일 발송(SMTP · 외부 업체) | 계정 인증 · IP 제한 있으면 .62 | 메일 1통 |

## §3 .62 목록 수집 (읽기 전용 · 결과는 이 절 아래 「결과」에 적는다)

모든 결과 파일 = `/home/administrator/mirror-inventory/` (전환 때 .57 로 같이 옮겨 대조에 쓴다).

**C1 · 패키지 · 런타임 · 도커**
▶ 실행 위치: .62 · administrator
```bash
mkdir -p ~/mirror-inventory && cd ~/mirror-inventory && apt-mark showmanual > apt-manual.txt && dpkg-query -W -f='${Package} ${Version}\n' > dpkg-versions.txt && ls -1 /etc/apt/sources.list.d > apt-sources.txt; echo "== runtime"; node -v; npm -v; pm2 -v; ts-node -v 2>&1; java -version 2>&1 | head -1; python3 -V; ~/rembg-venv/bin/python -V 2>&1; docker version --format 'docker {{.Server.Version}}'; docker compose version; echo "== containers"; docker ps -a --format '{{.Names}} | {{.Image}} | {{.Status}}'; docker inspect --format '{{.Name}} image={{.Image}} restart={{.HostConfig.RestartPolicy.Name}} dir={{index .Config.Labels "com.docker.compose.project.working_dir"}}{{range .Mounts}} | {{.Type}}:{{.Source}}->{{.Destination}}{{end}}' $(docker ps -aq) | tee docker-inspect.txt; echo "== counts"; wc -l apt-manual.txt dpkg-versions.txt; cat apt-sources.txt
```
결과(1111 21:1x):
- 런타임 = Node **v24.22.2** · npm 11.19.1 · pm2 **6.0.14** · ts-node 10.9.2 · Java **1.8.0_512** · Python 3.12.3(시스템 = venv) · 도커 **29.2.1** · compose v5.0.2.
- apt = 수동 설치 89 · 전체 904 · 저장소 = docker.list · nodesource.list · tailscale.list · ubuntu.sources(+ curtin.orig).
- 컨테이너 넷 · 만든 방식이 둘로 갈린다:

| 컨테이너 | 이미지 태그 | 재시작 정책 | 만든 방식 | 데이터 |
|---|---|---|---|---|
| targetup-postgres | postgres:15 | always | compose · 폴더 `/home/administrator/targetup` | 볼륨 targetup_pgdata |
| targetup-redis | redis:7-alpine | always | compose · 같은 폴더 | 볼륨 targetup_redisdata |
| targetup-mysql | mysql:8.4 | unless-stopped | **docker run(compose 없음)** · 1111 기준 Up 24 hours | 볼륨 targetup_mysqldata |
| pay-ingest-db | mariadb:10.11 | unless-stopped | **docker run(compose 없음)** | bind `/home/administrator/pay-ingest-data` |

- 뒤따름 = compose 폴더 `/home/administrator/targetup`(앱 폴더 targetup-app 과 다름)을 D16 으로 더함 · docker run 둘은 실행 인자(포트 · 명령 · env 이름)를 C1-보충으로 뽑아 .57 에서 같은 인자로 다시 만든다 · 이미지는 태그가 아니라 저장소 digest 로 고정.
- 기록만 = targetup-mysql 이 24시간 전(11-10 저녁)에 다시 떴다(원인 미확인 · 이전 범위 밖).

**C1-보충 · 이미지 digest · docker run 인자 · compose 폴더**
▶ 실행 위치: .62 · administrator
```bash
cd ~/mirror-inventory; for i in $(docker ps -aq); do docker image inspect --format '{{.RepoTags}} {{.RepoDigests}}' $(docker inspect --format '{{.Image}}' $i); done; docker inspect --format '{{.Name}} cmd={{json .Config.Cmd}} ports={{json .HostConfig.PortBindings}} net={{.HostConfig.NetworkMode}} env={{range .Config.Env}}{{index (split . "=") 0}},{{end}}' $(docker ps -aq); docker inspect $(docker ps -aq) > docker-inspect-full.json; chmod 600 docker-inspect-full.json; ls -la ~/targetup | awk '{print $1,$3,$NF}'
```
(env 는 이름만 출력 · 값이 든 전체 inspect 는 600 파일로만 저장)
결과(1111 21:2x · 전체 inspect = `~/mirror-inventory/docker-inspect-full.json` 600):

| 컨테이너 | 고정 이미지(pull 할 값) | 실행 인자 | 포트 | 네트워크 | env 이름 |
|---|---|---|---|---|---|
| pay-ingest-db | `mariadb@sha256:be981e4113326ada8d6004174dd09eeaefc03094037f811182a52d4f2e737350` | `--sql-mode=` | **23388 모든 주소**(방화벽 = pay-ingest-fw) | bridge | TZ · MARIADB_ROOT_PASSWORD |
| targetup-mysql | `mysql@sha256:a2d126916bc2ba79a890a4bf62d305eb8b68fcbdd35c6e582d529df18faf5ebb`(태그 mysql:8 · mysql:8.4 같은 이미지) | `--default-time-zone=+09:00` `--mysql-native-password=ON` | 127.0.0.1:3306 | bridge | MYSQL_PASSWORD · MYSQL_ROOT_PASSWORD · MYSQL_DATABASE · MYSQL_USER |
| targetup-postgres | `postgres@sha256:98fe06b500b5eb29e45bf8c073eb0ca399790ce17b1d586448edc4203627d342` | `postgres` | 127.0.0.1:5432 | targetup_default(compose) | POSTGRES_PASSWORD · POSTGRES_DB · POSTGRES_USER |
| targetup-redis | `redis@sha256:02f2cc4882f8bf87c79a220ac958f58c700bdec0dfb9b9ea61b62fb0e8f1bfcf` | `redis-server` | 127.0.0.1:6379 | targetup_default | — |

- compose 폴더 `~/targetup` = `docker-compose.yml` 하나.
- .57 에서 만드는 법 = PG · Redis 는 그 compose 파일로 · MySQL · PAY 는 위 인자 + 전체 inspect 의 env 값 · 재시작 정책(unless-stopped)으로 `docker run`(전환 때 · §8-5). 볼륨 이름 · 경로가 같아야 복사한 데이터를 그대로 쓴다.

**C2 · 사용자 · cron · pm2 · 시스템 기본값**
▶ 실행 위치: .62 · administrator
```bash
cd ~/mirror-inventory; id; getent passwd administrator; crontab -l > crontab-administrator.txt 2>&1; sed -E 's/((PASS|PASSWORD|TOKEN|SECRET|KEY)[A-Z_]*=)[^ ]*/\1***/Ig' crontab-administrator.txt; echo "== pm2"; pm2 ls; pm2 conf pm2-logrotate 2>/dev/null | grep -E "max_size|retain|compress|rotateInterval"; echo "== ssh dir"; ls -la ~/.ssh | awk '{print $1,$3,$NF}'; echo "== system"; hostnamectl | grep -E "hostname|Operating|Kernel"; timedatectl | grep -E "Time zone|NTP"; locale | head -2; swapon --show; echo "== home"; ls -la ~ | awk '{print $1,$3,$NF}'
```
결과(1111 21:2x):
- 사용자 = `administrator` uid 1000 · gid 1000 · 그룹 adm(4) · cdrom(24) · sudo(27) · dip(30) · plugdev(46) · lxd(101) · **docker(988)** · 셸 /bin/bash · 설명 invito.
- administrator crontab 5줄(값 가림 결과 비밀 없음) · **@reboot pm2 resurrect 줄 없음**(1007 중복은 이미 정리됨 · 부팅 기동 = pm2-administrator.service 하나):

| 주기 | 무엇 |
|---|---|
| 매분 | `flock -n /tmp/monitor-dist.lock … monitor-dist.sh` → `~/dist-monitor.log` |
| 03:00 | `backups/backup.sh` → `backups/cron.log` |
| 08:30 | `backups/backup-monitor.sh` → `backups/monitor.log` |
| 08:40 | `targetup-app/scripts/security-watch.sh` → `backups/security-watch.log` |
| 매분 | `node …/backend-watchdog.js`(C124) → `~/backend-watchdog.log` |

- pm2 = 4 앱(hanjuldm-api · outreach-render · studio-py · targetup-backend) + pm2-logrotate(max_size 100M · retain 400 · compress true · rotateInterval `0 0 * * *`).
- `~/.ssh` = authorized_keys(+ 옛 사본 2) · id_rsa_backup(.pub · .59 백업용) · known_hosts(.old).
- 시스템 = hostname invito · Ubuntu 24.04.3 · 커널 6.8.0-142 · Asia/Seoul · NTP active · LANG en_US.UTF-8 · **스왑 = 분할 /dev/sda3 16G**(.57 요청 분할에 스왑 없음 → .57 은 16G 스왑 파일로 같은 크기 · X6).
- 홈 = 앱 · 에이전트 · 백업 외에 진단 스크립트 · 에이전트 배포본 · SQL 덤프 · env 사본 · `.gnupg` · `.u2net`(rembg 모델) · `kmc` · `legacy-restore` · root 소유 파일 · uid 999 소유 `pay-ingest-data` 등이 섞여 있다 → **홈은 목록을 고르지 않고 통째로 복사**(D14 · 숫자 uid 그대로 · D15 만 제외).
- 기록만(이전 범위 밖 · 추가 과제) = 홈에 평문 비밀이 든 파일(`.git-credentials` · env 사본 셋 · `synthetic-sync-*.env`)과 고객 데이터가 든 SQL 덤프 여럿이 흩어져 있다. 미러는 그대로 옮기고, 정리는 전환 뒤 따로.

**C3 · systemd · cron · /etc 목록**
▶ 실행 위치: .62 · root 셸
```bash
cd /home/administrator/mirror-inventory; systemctl list-unit-files --state=enabled --no-pager > units-enabled.txt; systemctl list-timers --all --no-pager > timers.txt; echo "== custom units"; ls /etc/systemd/system/*.service /etc/systemd/system/*.timer 2>/dev/null; ls -d /etc/systemd/system/*.d 2>/dev/null; echo "== cron"; ls -la /etc/cron.d; crontab -l 2>&1 | sed -E 's/((PASS|PASSWORD|TOKEN|SECRET|KEY)[A-Z_]*=)[^ ]*/\1***/Ig'; echo "== etc"; ls /etc/tmpfiles.d /etc/sysctl.d /etc/logrotate.d /usr/local/bin /etc/apparmor.d /etc/security/limits.d 2>&1; ls /etc/bito-*.env 2>&1; ls -la /etc/rc.local /etc/iptables 2>&1; cat /etc/docker/daemon.json 2>&1 | head -3; du -sh /opt/* 2>/dev/null; chown -R administrator: /home/administrator/mirror-inventory
```
결과(1111 21:3x · 전체 = `units-enabled.txt` · `timers.txt`):
- 우리 유닛(`/etc/systemd/system`) = `bito-agent` · `-hanjul02` · `-hanjul03` · `-hanjul-04`(넷 다 `.service.d` 드롭인 있음) · `bito-agent-watchdog.service` · `.timer` · `bito-agent-watchdog-failure.service` · `pay-ingest-fw.service` · `pm2-administrator.service`. 그 밖 드롭인 = `sshd-keygen@.service.d` · **`suricata.service.d`**. 나머지(dbus 별칭 · iscsi · syslog · vmtoolsd)는 패키지가 만든 것.
- **보안 도구가 더 있다** = suricata(침입 탐지 · 드롭인 있음) · clamav-freshclam(백신 갱신) · sysstat → §2-2 S20 · S21 로 더함.
- cron = root crontab 없음 · `/etc/cron.d` = certbot · e2scrub_all · sysstat(패키지 기본) → 우리 cron 은 administrator crontab 5줄이 전부.
- /etc 우리 손 = tmpfiles `vito-agent.conf` · sysctl `90-hardening.conf` · `99-sysctl.conf` · limits `90-nocore.conf` · AppArmor `hanjul-render-chrome`(+ `local/`) · `/usr/local/bin/ops-alert` · env `/etc/bito-ops-alert.env` · `/etc/bito-watchdog.env`.
- **`/etc/rc.local` · `/etc/iptables` 없음 · `/etc/docker/daemon.json` 없음** → 23388 출처 제한은 `pay-ingest-fw.service` 하나(SERVERS §3 「네 곳」은 1014 개정 뒤 이 유닛으로 모임) · ufw 쪽 규칙은 C4 에서 확인.
- /opt = bito-agent 117M · -hanjul02 32M · -hanjul03 30M · -hanjul-04 31M · bito-watchdog 68K · containerd 12K · hanjul-chrome 403M.

**C4 · 네트워크 · 방화벽 · nginx · 인증서 · SSH**
▶ 실행 위치: .62 · root 셸
```bash
echo "== net"; ip -br addr; ip route; grep -vEi "password" /etc/netplan/*.yaml; echo "== fw"; ufw status numbered | head -40; iptables -S DOCKER-USER; echo "== nginx"; nginx -v 2>&1; ls -la /etc/nginx/sites-enabled | awk '{print $1,$NF}'; ls /etc/nginx/modules-enabled; echo "== certs"; certbot certificates 2>/dev/null | grep -E "Certificate Name|Domains|Expiry"; echo "== fail2ban"; fail2ban-client status | tail -2; echo "== ssh"; sshd -T 2>/dev/null | grep -E "^(port|permitrootlogin|passwordauthentication|pubkeyauthentication) "; ls /etc/ssh/ssh_host_*_key.pub; echo "== tailscale"; tailscale status 2>&1 | head -3; echo "== ufw rules files"; grep -nE "DOCKER|23388" /etc/ufw/after.rules /etc/ufw/before.rules 2>&1 | head; echo "== ids av"; systemctl is-active suricata clamav-freshclam sysstat 2>&1; ls /etc/suricata 2>&1 | head; grep -vE "^\s*#|^\s*$" /etc/systemd/system/suricata.service.d/*.conf 2>&1 | head
```
결과(1111 21:4x):
- **네트워크** = `eno1` 58.227.193.62/**25** · 게이트웨이 58.227.193.1 · DNS 210.220.163.82 · eno2~4 꺼짐(dhcp4 true) · netplan = **cloud-init 이 만든 파일**(머리 주석 = 「재부팅 때 덮일 수 있음 · 끄려면 `/etc/cloud/cloud.cfg.d/99-disable-network-config.cfg`」) · 도커 브리지 172.17(docker0) · 172.18(targetup_default) · tailscale0 100.88.72.107. .54 · .57 · .58 · .59 · .63 · .65 모두 같은 /25 대역(같은 스위치 구간 → 장비 주소 기억 = arping 필요).
- **ufw** = 80 · 443 모두 허용 · 3000 · 9001:9011 거부 · **22 = 세 IP 만 허용**(115.138.27.202 owner-ssh · 180.226.236.94 office-ssh · 106.101.139.145 temp-harold-tether-1025) · IPv6 같은 꼴. (SERVERS 1003 「출발지 제한 없음」은 그 뒤 바뀐 것)
- **DOCKER-USER(23388)** = 허용 5(139.150.81.213 · .65 · .58 · .57 · .54) + DROP · **같은 규칙이 두 곳에 있다** = `pay-ingest-fw.service` + `/etc/ufw/after.rules` 32~43행(0820 영속화 블록) → 둘 다 그대로 옮긴다(OPS 「소유 = 유닛 하나」와 다름 · 추가 과제 기록).
- **nginx 1.24.0** · sites-enabled = hanjul-flyer(사본) · `hanjul-flyer.bak.d159` · `hanjul-flyer.bak.d159-3`(**백업 파일이 sites-enabled 안에 있어 같이 읽힘** · 추가 과제 기록) · hlj(심볼릭) · targetup · targetup-app · targetup-company(사본) · 모듈 = ndk · modsecurity.
- **인증서 7** = app.hanjul.ai(01-05) · hanjul-flyer.com 외 5 도메인(12-25 · 43일) · hanjul.ai(01-05) · hlj.kr(02-01) · sys.hanjul-flyer.co.kr(02-06) · sys.hanjullo.com(01-05) · www.hanjul.ai(01-11) → 전환 뒤 `certbot renew --dry-run` 필수.
- fail2ban 감옥 3 = nginx-badbot · nginx-limit-req · sshd.
- **SSH 실제 값** = port 22 · permitrootlogin no · pubkey yes · password yes · 호스트 키 ecdsa · ed25519 · rsa.
- tailscale = .62 `invito-1` 100.88.72.107 + 노트북 · 휴대폰(43일 전) · 지금도 켜져 있음(Q3).
- suricata = active(드롭인 = CPUQuota 200% · Nice 10 · IO idle · `/etc/suricata` 에 rules · suricata.yaml(+ bak) · threshold · classification · reference) · clamav-freshclam = **inactive** · sysstat = active.

**C4 로 바뀐 계획**
1. IP 를 바꾸기 전에 두 서버 모두 cloud-init 네트워크를 끈다(`99-disable-network-config.cfg`) · 아니면 재부팅 때 옛 IP 로 덮일 수 있다(§8-4 전제).
2. 복사 동안 .57 ufw 에 「22 ← 58.227.193.62」 임시 허용 한 줄(§7 전제) · 전환 뒤 지움. .57 의 22 허용 목록은 .62 와 같은 세 IP 로 시작(S0-4).
3. 바깥 확인(노트북)은 허용 IP 115.138.27.202 에서 하므로 「열림」 판정 = 그 IP 기준.

**C5 · 복사 대상 파일 수(복사 시간 계산용)**
▶ 실행 위치: .62 · root 셸
```bash
for d in /var/lib/docker/volumes/targetup_mysqldata /var/lib/docker/volumes/targetup_pgdata /home/administrator /opt /etc; do printf "%10s files  %s\n" "$(find $d -xdev -type f 2>/dev/null | wc -l)" "$d"; done
```
결과(1111 21:5x) = MySQL 볼륨 344 · PG 볼륨 3,041 · /home/administrator **140,354** · /opt 363 · /etc 1,704 → 합 약 14.6만 파일 · 111GB. 파일 수는 rsync 목록 비교에 몇 초~몇십 초 수준이라 1차 복사 추정(약 20분 · 전송 속도가 정함)은 그대로. 증분 회차의 시간은 MySQL 큰 파일의 변경분이 정한다(K3 실측).

**C6 · tailscale 쓰는 방식(Q3 = 필수 · 새 .57 을 같은 방식으로 맞추려고)**
▶ 실행 위치: .62 · root 셸
```bash
tailscale version | head -1; systemctl is-enabled tailscaled; tailscale debug prefs 2>/dev/null | grep -E '"(RunSSH|Hostname|AdvertiseTags|ShieldsUp|CorpDNS|RouteAll|AdvertiseRoutes|ExitNodeID)"'; ufw status verbose | grep -i tailscale
```
결과(1111 22:1x) = tailscale **1.104.5** · tailscaled enabled · RunSSH **false**(tailscale 자체 SSH 안 씀 = tailnet IP 로 보통 sshd 22 에 붙는다) · Hostname 빈 값(OS 이름 invito 를 씀 · 관리 화면 이름 `invito-1`) · 태그 없음 · CorpDNS true · 경로 광고 · 출구 노드 없음 · **ufw 에 tailscale 줄 없음**(tailnet 연결은 tailscale 이 스스로 넣는 방화벽 줄로 받는 것으로 보임 · 확인 = `iptables -S ts-input` · 미실측).
→ .57 = 같은 판 1.104.5 설치 · `tailscale up` 기본값(SSH 끔 · 태그 없음 · DNS 받기 켬) · Harold 가 브라우저에서 새 기기 승인 · 새 기기 이름은 관리 화면에서 확인(`invito-1` 은 .62 가 쓰는 중). 세팅 끝에 노트북 → .57 tailnet IP 22 접속 실측.

**C7 · 빠짐 점검 보충(1111 22:2x 원장 재점검에서 나온 것)**
▶ 실행 위치: .62 · root 셸
```bash
echo "== web roots"; grep -rhoE "^\s*(root|alias)\s+[^;]+" /etc/nginx/sites-enabled /etc/nginx/conf.d | sort -u; echo "== root home"; du -sh /root 2>/dev/null; ls -la /root | awk '{print $1,$NF}' | head -40; echo "== boot"; cat /proc/cmdline; grep -E "^GRUB_CMDLINE" /etc/default/grub; echo "== snap"; snap list 2>&1 | head; echo "== users"; awk -F: '$3>=1000 && $7 ~ /sh$/ {print $1,$3,$7}' /etc/passwd; ls /etc/sudoers.d; echo "== fonts"; ls /usr/local/share/fonts /home/administrator/.fonts /home/administrator/.local/share/fonts 2>&1 | head; fc-list :lang=ko family 2>/dev/null | sort -u | head; echo "== suricata rules"; du -sh /var/lib/suricata 2>&1; echo "== var"; du -sh /var/www /var/lib/fail2ban /var/log 2>/dev/null; echo "== qtmsg conf"; ls /home/administrator/agent1/conf 2>&1; grep -rilE "licen|mac.?addr" /home/administrator/agent1/conf 2>/dev/null | head; echo "== db hosts"; grep -hE "^(DB|PG|POSTGRES|MYSQL|REDIS|PAY|DATABASE)[A-Z_]*(HOST|URL|DSN|PORT)=" /home/administrator/targetup-app/packages/backend/.env /home/administrator/targetup-app/.env 2>/dev/null | sed -E 's#(://[^:/@]+):[^@]*@#\1:***@#' | cut -c1-120; echo "== arping"; command -v arping || echo "arping 없음"
```
(비밀 = DB 주소의 비밀번호 자리는 *** 로 가림 · QTmsg 는 라이선스 · MAC 이 든 파일 이름만)
결과(1111 22:3x):
- 웹 루트 = 홈 안 넷(hanjuldm-app downloads · admin-frontend dist · frontend dist · targetup-app frontend dist) + **`/var/www/certbot`**(인증서 갱신 확인용 · 16K) → D18 = `/var/www` 통째.
- `/root` 118M = 비토 에이전트 백업 · 설치 yaml(비밀 포함 · 600) · gateway 해시 env · `.gnupg` · `.ssh` · `.pm2` · `data` · memtester 1026 기록 · nodesource 옛 목록 등 → D17 통째(열어 보지 않음).
- 부팅 인자 = 기본값(GRUB_CMDLINE 빈 값) · snap 0 · uid 1000 이상 사용자 = administrator 하나.
- **`/etc/sudoers.d`** = `hanjullo-v120-canary-r4` · `vito-hanjul02-v120-auth-recovery` · `vito-hanjul02-v120-minimal`(+ README) → 비토 에이전트 운영용 권한 파일 · 통째 복사 · 그 파일이 가리키는 서비스 계정이 있는지 C8.
- **글꼴 = `/usr/local/share/fonts` 에 Noto Sans CJK(KR 포함)를 손으로 넣음** → 렌더 · 전단 · 포스터 한글 글꼴 · P9 로 통째 복사.
- suricata 규칙 50M(S23 통째) · fail2ban 804K · `/var/log` 3.4G.
- QTmsg `agent1/conf` = `pk.key` · `qtmsg.xml`(+ 사본 둘) · 라이선스 · MAC 글자 0 → 에이전트 폴더째 옮기면 된다(D7).
- 백엔드 DB 주소 = PG · MySQL · Redis 전부 127.0.0.1 → 주소 바꿀 것 0.
- **arping 없음** → 전환 날 낮에 두 서버 `iputils-arping` 설치(§8-2).

**C7 로 바뀐 계획** = D17 · D18 · P9 확정 · `/var/log` 는 섞지 않고 `.57:/var/log-from-62/` 로 따로 복사(X9 · 3.4G · 기록 끊김 없게).

**C8 · 서비스 계정 · 원격 관리 칩**
▶ 실행 위치: .62 · root 셸
```bash
grep -hE "^(User|Group)=" /etc/systemd/system/bito-agent*.service /etc/systemd/system/bito-agent*.service.d/*.conf /etc/systemd/system/pay-ingest-fw.service /etc/systemd/system/pm2-administrator.service 2>/dev/null | sort | uniq -c; echo "== sys users 100-999"; awk -F: '$3>=100 && $3<1000 {print $1,$3,$4,$6,$7}' /etc/passwd; echo "== owners"; stat -c '%U:%G %n' /opt/bito-agent* /opt/bito-watchdog /opt/hanjul-chrome; grep -hvE "^\s*#|^\s*$" /etc/sudoers.d/* 2>/dev/null | awk '{print $1}' | sort -u
```
결과(1111 22:4x):
- 우리 유닛의 실행 계정 = root 8 · administrator 1(pm2-administrator) · 그룹 root 4 → **서비스 전용 계정 없음**.
- uid 100~999 = 전부 패키지가 만든 계정(systemd-* · dhcpcd · messagebus · syslog · uuidd · tcpdump · tss · landscape · fwupd-refresh · usbmux · sshd · clamav · **_aide**) → 따로 맞출 계정 0. `pay-ingest-data` 의 uid 999 는 컨테이너 안 계정이라 숫자 그대로 옮기면 된다(--numeric-ids).
- /opt 소유 = 전부 root:root · sudoers.d 규칙 주체 = administrator 하나.
- **AIDE(파일 무결성 검사 · `_aide`)가 깔려 있다** → 패키지는 P1 목록으로 깔리고 · 검사 기준 DB 는 서버마다 다시 만든다(옮기면 모든 파일이 바뀐 것으로 보임 · X10).
- docker 그룹 = .62 gid 988 · .57 에서 988 이 이미 다른 그룹에 쓰이면 그 그룹을 먼저 옮기거나 다른 번호 · 그룹 docker 소유 파일은 실행 때 생기는 소켓뿐이라 숫자가 달라도 동작 차이 0(T1 에서 확인).

**수집 끝(C1 ~ C8 · 1111 22:4x)** → 남은 = §4 결정 · .57 받기(S0).

## §4 Harold 질문 (답 = 결정 칸에 적는다)

| # | 질문 | 기본안(답 없으면) | 필요 시점 | 결정 |
|---|---|---|---|---|
| Q1 | 전환 날짜 · 시각 | 예약 발송 · 여정 · 싱크(메트로시티 00:00) · 03:00 백업 · 07:00 작업이 비는 창을 SQL 로 뽑아 드림 → 그중에서 | 1차 복사 · 반복 증분 실측 뒤 | |
| Q2 | 새 .57 SSH = 키 로그인만으로 잠글지 | **바꾼 기본안(1111 22:0x) = .62 와 같게(비밀번호 + ufw 22 를 IP 셋으로 제한)** · 이유 = .62 는 이미 IP 제한으로 바깥 무차별 대입이 막혀 있어 키의 추가 이득이 작고 · KVM 이 없어 키를 잃으면 들어갈 길이 없다(Harold 비밀 분실 전례) · 테더링 IP(106.101.139.145 · 1025 임시)는 Q11 | .57 받은 직후 | |
| Q12 | .57 바이오스 「정전 뒤 전원이 돌아오면 자동으로 켜짐(AC Power Recovery = Power On)」 | 우리가 한다(Harold 1111 「설치도 시간 지나서 해 주는데 그것까진 못 물어봐」) → .57 받은 뒤 원격 관리 칩(BMC)이 있으면 OS 에서 `ipmitool chassis policy always-on` · 없으면 OS 에서 바꿀 길이 없음 → 위험으로 기록 · 다음 업무 시간에 하나로호스팅에 요청 | S0-5 | **우리가 함(1111)** |
| Q13 | 끊긴 동안의 080 거부 = nginx 접근 기록에서 다시 부르기로 메울지(나래에 재시도 여부를 따로 물을지) | 접근 기록으로 메운다 · 나래 문의는 선택 | 전환 전 | |
| Q11 | ufw 22 허용의 테더링 IP `106.101.139.145`(1025 임시 · 휴대폰 통신사 주소는 보통 여러 사람이 나눠 씀)를 .57 에서 뺄지 | 뺀다(X7) | 세팅 때 | **뺀다(Harold 1111 「테더링 말고 테일스케일은 필수」)** |
| Q3 | tailscale(출장용 접속망)을 새 .57 에도 넣을지 | — | 세팅 때 | **필수 · 넣는다(Harold 1111 22:0x)** → 새 기기로 인증(상태 파일 복사 금지 · 두 대가 같은 신원이 됨) · 쓰는 방식은 C6 으로 확인 |
| Q4 | 고객 공지 여부(밤 몇 분 끊김) | 공지 없음(설계서 §6 · 바깥 접수 거의 없는 밤) | 날짜 정할 때 | |
| Q5 | 복사 제외 = `targetup-git-corrupt-1102` 하나만 · MySQL slow log 7.1G · 백업 폴더는 포함 | 그대로 | 1차 복사 전 | |
| Q6 | OS 패키지 판 = 최신 보안 업데이트로 깔고 · 판을 고정할 것(Node · 도커 이미지 · Java · 파이썬)만 .62 와 같게 | 그대로(추천 · 보안 장부 3번) | 세팅 때 | |
| Q7 | .62 는 전환 뒤 .57 IP 로 켠 채 1주 보관(서비스 전부 끔 · 자동 시작 끔) → 메모리 시험 · 넥스서버 청구 | 그대로 | 전환 때 | |
| Q8 | QTmsg 에이전트 11개(1007 기준 경로 발송 0)를 그대로 옮겨 똑같이 켤지 | 그대로 옮기고 지금처럼 켠다(완전 거울) | 세팅 때 | |
| Q9 | 하나로호스팅에 **임시 IP .63 을 전환 전에 시험용으로 써도 되는지** 확인(새 .57 에 .63 을 더해 「더함 → 다시 접속 → 뺌」 · arping · 나가는 주소를 미리 리허설 · .62 운영은 건드리지 않음) | 묻는다(추천) | 세팅 끝난 뒤 | |
| Q10 | 하나로호스팅에 전환 날짜를 언제 알릴지 | 날짜 정한 날 바로 | Q1 뒤 | |

## §5 새 .57 인수 점검 (S0 · 미러 전에 전부 통과)

**S0-1 · 받은 상태 확인**
▶ 실행 위치: .57 · root 셸(하나로호스팅이 준 접속)
```bash
lsb_release -d; uname -r; nproc; free -g | head -2; lsblk -o NAME,SIZE,TYPE,MOUNTPOINT; df -h; swapon --show; ip -br addr; ip route; ping -c 2 -W 2 58.227.193.65; ping -c 2 -W 2 8.8.8.8; timedatectl | grep "Time zone"; lsblk -f | grep -vE "loop"; getent passwd 1000; awk -F: '$3>=1000 && $7 ~ /sh$/ {print $1,$3}' /etc/passwd; dmidecode -t baseboard -t memory | grep -E "Manufacturer|Product Name|Part Number|Serial Number|Size|Configured Memory Speed|Error Correction Type" | grep -v "No Module"
```
(dmidecode = 보드 제조사 · 메모리 장마다 제조사 · 부품 번호 · 일련번호 · 속도 · ECC 여부 → .62 의 「제조사 UNKNOWN」과 대조 · 보증 근거로도 남김)
통과 = Ubuntu 24.04.3 · **분할 = 하나로호스팅 제안안(1111 22:2x · 내용 미확인 · X11)** → 경로는 분할과 상관없이 같으므로 **용량 기준으로 판정**: `/var/lib/docker` 가 놓이는 곳 여유 ≥ 300G(볼륨 83G + 이미지 + 증가) · `/home` 이 놓이는 곳 여유 ≥ 100G(지금 27G) · `/` 여유 ≥ 30G · 스왑 30G(X6) · 1TB 디스크는 마운트 안 됨(X12) · 파일 시스템 기록 · IP 58.227.193.57 · 바깥 통신 됨 · **uid 1000 이 비어 있거나 administrator**(하나로호스팅이 다른 이름으로 1000 을 만들었으면 S1 전에 정리) · 커널 판 기록(X5).
결과: (대기)

**S0-0 · DNS · 기본 도구(1111 실측 = 최소 설치라 ufw · dmidecode · memtester 없음 · 기본 DNS 210.220.163.82 가 .57 에 SERVFAIL)**
▶ 실행 위치: .57 · root 셸
```bash
resolvectl dns eno1 8.8.8.8 1.1.1.1 && resolvectl query archive.ubuntu.com && apt-get install -y memtester smartmontools dmidecode ufw rsync iputils-arping && ufw allow from 115.138.27.202 to any port 22 proto tcp comment 'owner-ssh' && ufw allow from 180.226.236.94 to any port 22 proto tcp comment 'office-ssh' && ufw default deny incoming && ufw default allow outgoing && ufw --force enable && ufw status numbered
```
- `&&` 사슬에 실패를 가리는 파이프(`| head` 등)를 넣지 않는다(1111 23:3x 사고 = 이름 찾기 실패가 `| head` 로 가려져 apt 가 멈춤).
- DNS 는 이번 부팅 동안만(영구 = T2 · X14). 통과 = query 줄에 IP · `Status: active` · 22 허용 둘 · **새 창 접속 성공**.

**S0-2 · 점검 도구 설치 · 디스크 상태**
▶ 실행 위치: .57 · root 셸
```bash
apt-get update && apt-get install -y memtester smartmontools dmidecode && for d in $(lsblk -dno NAME,TYPE | awk '$2=="disk"{print $1}'); do echo "== /dev/$d"; smartctl -i /dev/$d | grep -E "Model|Capacity|Rotation"; smartctl -H -A /dev/$d | grep -E "overall-health|Critical Warning|Media and Data Integrity|Percentage Used|Power On Hours|Unsafe Shutdowns|Error Information|Reallocated|Wear_Leveling|Total_LBAs_Written|Data Units Written"; done
```
통과 = 디스크 둘(3TB 설치 · 1TB) 모두 `PASSED` · Critical Warning 0 · Media and Data Integrity Errors 0(SATA 면 Reallocated 0) · 마모율(Percentage Used)과 사용 시간(Power On Hours)은 기록(4년 쓴 장비 · 설치 디스크의 마모율이 높으면 Harold 판단).
결과: (대기)

**S0-3 · 메모리 검사(오래 걸림 · 접속이 끊겨도 계속)**
▶ 실행 위치: .57 · root 셸
```bash
nohup memtester 52G 1 > /root/memtester-$(date +%m%d-%H%M).log 2>&1 & echo started; sleep 5; tail -3 /root/memtester-*.log
```
진행 확인 = `tail -5 /root/memtester-*.log` · 통과 = 끝에 `Done.` · `FAILURE` 0. 52G = 62G 중 OS 몫을 남긴 크기(가용이 더 적으면 그만큼 줄인다). 걸리는 시간 = 미실측(끝난 시각을 결과에 적는다).
결과(1112 아침 확인) = **통과** · 52G(53,248MB · mlock 성공) 1회전 전 항목 `ok` · 끝 `Done.` · `FAILURE` 0 · 걸린 시간 약 2시간 30분대(1:24 에 Bit Flip 162/512 · 분당 약 9단계로 계산 · 끝난 정확한 시각 미기록). 비교 = .62 는 1026 에 8G 검사로 Stuck Address · Block Sequential · Checkerboard · Bit Flip 에서 실패(INFRA §3).

**S0-5 · 정전 뒤 자동 켜짐(Q12)**
▶ 실행 위치: .57 · root 셸
```bash
modprobe ipmi_si 2>/dev/null; modprobe ipmi_devintf 2>/dev/null; ls /dev/ipmi* 2>&1; dmidecode -t 38 | grep -E "Interface Type|Base Address" || echo "BMC 기록 없음"
```
- `/dev/ipmi0` 이 있으면 → `apt-get install -y ipmitool && ipmitool chassis policy always-on && ipmitool chassis status | grep -i "power restore"` → `always-on` 확인.
- 없으면 → OS 에서 바꿀 길이 없다 · 위험 기록(정전 뒤 꺼진 채면 현장 출동 전까지 정지) · 다음 업무 시간에 하나로호스팅에 바이오스 설정 요청.
결과: (대기)

**S0-4 · 접속 보안(Q2 결정 뒤)**
1. 노트북 공개키를 `/root/.ssh/authorized_keys`(전환 전 작업용) 와 administrator 에 넣는다.
2. **두 번째 창에서 키 로그인 성공을 확인한 뒤에만** `/etc/ssh/sshd_config.d/00-keyonly.conf` = `PasswordAuthentication no` → `sshd -t && systemctl reload ssh`.
3. 첫 창을 닫기 전에 세 번째 창으로 다시 키 로그인 확인.
4. ufw = 22 만 허용 → enable(세팅 중 바깥 노출 = SSH 하나).
결과: (대기)

## §6 같은 판 세팅 (서비스는 켜지 않는다)

| # | 무엇 | 끝 = 측정 |
|---|---|---|
| T1 | **도커 설치 전에** `docker` 그룹을 gid 988 로 먼저 만든다 → administrator = uid 1000 · gid 1000 · 그룹 adm · cdrom · sudo · dip · plugdev · lxd · docker · 셸 /bin/bash · 설명 invito(C2 값) | `id administrator` 가 .62 와 글자까지 같음 |
| T2 | **호스트 이름 `invito`**(받을 때 `usomsms` · `hostnamectl set-hostname invito` + `/etc/hosts` 줄 · tailscale 인증 전에) · 시간대 Asia/Seoul · 로캘 en_US.UTF-8 · sysctl · limits(C2 · C3 값) | `hostname` = invito · diff 0 |
| T3 | apt 저장소 · 키(S12) → `apt-manual.txt` 목록 설치 → 판 고정 대상(P2 · P4 · P5 · P6)은 같은 판 지정 설치 | `dpkg-query` 목록 diff = §2-4 X2 범위만 |
| T4 | Node 24.22.x · npm · 전역 ts-node · pm2 · pm2-logrotate 같은 값 | `node -v` 등 같음 |
| T5 | 도커 이미지를 digest 로 pull(컨테이너는 만들지 않음) | `docker images --digests` 가 C1 과 같음 |
| T6-0 | 빠짐 점검 = 양쪽 `find /etc /opt -type f | sort` 목록 diff · 다른 줄 = 패키지 판 차이(X2 · X5) 또는 §2-4 로 설명되는 것만 남을 때까지 | 설명 안 되는 줄 0 |
| T6 | 시스템 설정 S1~S22 복사(root · rsync · 소유 · 권한 유지) → **꺼 둘 것은 끈 채**: 비토 에이전트 4 · watchdog timer · pm2-administrator · pay-ingest-fw · **certbot.timer**(도메인이 아직 .62 를 가리켜 갱신이 실패로 쌓임) · cron(administrator · root · cron.d 줄은 주석 처리한 사본으로) · 도커 컨테이너 없음 | `systemctl is-enabled` 목록 = 「전환 때 켤 목록」으로 따로 기록 · 켜진 것 = sshd · docker 데몬 · ufw · fail2ban · nginx(인증서 있는 상태로 · 바깥은 ufw 로 막힘) |
| T7 | nginx `nginx -t` · AppArmor 프로필 적재 · tmpfiles 생성 | 오류 0 |
| T8 | **비토 에이전트 = 파일만 놓는다**(/opt · 유닛 · 드롭인 · env · tmpfiles) · `systemctl start` · `doctor` · 시험 접속 **금지**(인증이 .62 의 운영 세션을 대체해 발송이 끊긴다) · 바이너리 판 = .62 와 해시 같음만 확인 | `sha256sum /opt/bito-agent*/bito-agent*` 가 .62 와 같음 · 유닛 disabled |

## §7 복사 · 검증

**전제**: .62 root → .57 root 로 미는 방식(.62 는 `permitrootlogin no` 라 .57 이 당겨 올 수 없다 · C4). 작업용 키 한 쌍을 .62 root 에 만들고 공개키만 .57 root 에 넣는다 · .57 ufw 에 `22 ← 58.227.193.62` 임시 허용 · 전환 뒤 둘 다 지운다.

**K1 · 1차 복사(서비스 켠 채 · 약 20분 추정)**
- 대상 = §2-1 D1~D14 + §2-2 S1~S19 · 제외 = D15.
- 방식 = `rsync -aHAX --numeric-ids --info=progress2` (소유 · 권한 · 하드링크 · ACL · 확장 속성 · 숫자 uid 그대로). 시작 · 끝 시각 · 전송량을 결과에 적는다.
- 켠 채 복사한 DB 볼륨은 어긋나 있어도 된다(마지막 복사가 덮는다). **이 사본으로 DB 를 띄우지 않는다.**

**K2 · 정적 파일 해시 대조(온라인 단계)**
- 대상 = 바뀌지 않는 것(D10 의 소스 · node_modules · D11 · D12 · D13 · 시스템 설정).
- 방식 = .62 대상 파일의 메모리 사본을 파일마다 비운 뒤(`dd iflag=nocache count=0` · .62 메모리가 틀린 사본을 들고 있던 실물 1112 §11) .62 에서 `rsync -n --checksum --itemize-changes`(양쪽 내용 해시를 비교 · 아무것도 옮기지 않음 · 보내는 쪽 표시 = `<f`) → 내용이 다른 파일(`>f`) · .57 에만 있는 파일(`*deleting`)을 폴더별로 셈 → 바뀌지 않아야 할 폴더에 줄이 있으면 그 파일만 다시 복사 → 다시 대조 0. 로그 · 큐 · 데이터처럼 운영 중 바뀌는 폴더의 줄은 K4 가 덮는다.

**K3 · 반복 증분(끊김 시간 실측)**
- K1 뒤 전환 직전까지 같은 rsync 를 켠 채 반복 → 매 회차 시간 · 전송량 기록 → 마지막 회차 시간 ≈ 전환 날 끊김 시간(Q1 근거).

**K4 · 마지막 복사(전환 밤 · 서비스 멈춘 뒤 · §8-3)**
- 같은 rsync + `--delete`(.62 에서 없어진 파일은 .57 에서도 지움).
- 해시 대조 = D1 · D2 · D3 · D4 · D6 · D7(멈춘 뒤라 고정) → 다르면 그 파일만 다시 → 0. **방식 = K2 와 같음(.62 메모리 사본 비움 → `rsync -n --checksum` · 복사한 전 범위 · 남는 줄 0 이 끝)** · 소요 시간 = K2 재대조 실측으로 추정해 멈춤 시간에 넣는다.
- DB 행 수 대조 = 멈추기 직전 .62 에서 뽑은 표별 행 수(§8-1 R3) vs .57 기동 뒤 같은 쿼리.

**한계(기록)**: .62 에 이미 들어 있는 값 안쪽 비트 변형은 해시 대조로 걸러지지 않고 그대로 간다(바이트 복사 · INFRA §8-2). 해시가 잡는 것 = 복사 중 생긴 어긋남뿐.

## §8 전환 (밤 · 한 단계씩 · 명령은 그 시각에)

**§8-1 멈추기 전 (.62)**
- R1 발송 대기 0: MySQL 각 라인 표 대기 행 0 · 비토 에이전트 대기 0 · 발송 중 캠페인 0.
- R2 다음 예약 발송 · 여정 실행 · 싱크 회차 시각이 전환 창 밖.
- R3 표별 행 수 기록(PG 주요 표 · MySQL 라인 표) → `~/mirror-inventory/rowcounts-before.txt`.
- R4 **.62 의 배포 판 · 마지막 DDL 기록** = `git -C /home/administrator/targetup-app rev-parse --short HEAD` · `status/DEPLOY-LEDGER.md` 머리의 deployed_head · 최근 DDL 카드(1112 기준 = ddbea40c · C129-DDL-1 `journeys.last_state_cursor_on`) → §8-6 에서 .57 과 대조. (K1 ~ 전환 사이 .62 에 배포 · DDL 이 들어가도 마지막 복사 K4 가 멈춘 .62 의 앱 폴더 · PG 볼륨을 통째로 옮기므로 따라온다 · 대조는 그것을 확인하는 칸)

**§8-2 .62 멈춤 + 자동 시작 끔**
- 미리(전환 날 낮) = 두 서버에 `iputils-arping` 설치(C7 = .62 에 있는지) · 두 서버 cloud-init 네트워크 끔 · 두 서버 tailscale 접속 확인.
- 순서 = **되살리는 장치부터 끈다**(감시가 남아 있으면 멈춘 것을 다시 켠다):
  1. administrator cron 5줄 주석(백엔드 감시 · dist 감시 · 백업 · 점검 · 보안 감시)
  2. `bito-agent-watchdog.timer` stop · disable · **`pg-amcheck.timer` · `k3-mirror.timer` stop · `k3-mirror.service` 가 아직 돌고 있으면 stop**(1112 임시 · 재부팅하면 사라짐 · 1113 02:45 기준 K3-1 이 idle 우선순위라 아직 도는 중)
  3. pm2 넷 stop → `pm2-administrator` disable
  4. 비토 에이전트 넷 `systemctl stop`(무손실 정지 · §1) → 로그에 정지 끝 줄 확인(`journalctl -u bito-agent* --since -5min`) → disable
  5. QTmsg 11 stop(`pkill -f qtmsg` · 11 → 0)
  6. 도커 컨테이너 넷 stop(MySQL · PG 깨끗이 닫힘 로그 확인) + 재시작 정책 no(`docker update --restart=no`)
  7. pay-ingest-fw · certbot.timer disable
- **nginx 는 끄지 않는다**(I2 까지) = 끊긴 동안 들어오는 요청(080 거부 콜백 · 짧은 주소 등)이 502 를 받더라도 접근 기록에 남아야 §8-6 에서 다시 부를 수 있다(E9). 시작 시각을 적어 둔다.
- 확인 = 떠 있는 java · node · bito 프로세스 0 · `systemctl is-enabled` 끔 · `crontab -l` 주석 · 바깥 경보(게이트웨이 「에이전트 끊김」 등)는 예상된 것으로 기록.

**§8-3 마지막 복사 · 해시 대조 (§7 K4)**

**§8-4 IP 바꾸기 (하나로호스팅 순서 · 단계마다 「더함 → 다시 접속 → 뺌」)**

| 단계 | 서버 | 작업 | 살아 있는 접속 | 확인 |
|---|---|---|---|---|
| I1 | .62 서버 | netplan 에 .63 을 더함(`netplan try` · .62 세션에서 확인 누름) → `arping -U` .63 | .62 | 노트북에서 .63:22 열림 |
| I2 | .62 서버 | .63 으로 다시 접속 → .62 를 뺌(`netplan try` · .63 세션에서 확인) | .63 | .62 는 이제 아무도 안 씀 |
| I3 | .57 서버 | 먼저 .57 ufw 에 80 · 443 을 연다(nginx 가 이 순간부터 요청을 기록하게 · E9) → .62 를 더함(.57 세션에서 확인) → `arping -U` .62 | .57 | 노트북에서 .62:22 열림 · 이 사이에는 .57 이 아직 주 주소라 나가는 주소가 .57 일 수 있다(서비스 아직 안 켬 · 문제 없음) |
| I4 | .57 서버 | .62 로 다시 접속 → .57 을 뺌 | .62 | **`ip route get 58.227.193.65` · `… 58.227.193.59` src = .62** |
| I5 | .62 서버 | .57 을 더함(.63 세션) → .57 로 다시 접속 → .63 을 뺌 | .57 | .63 반납 |

- 전제 = 두 서버 모두 cloud-init 네트워크 끔(C4 · 재부팅 때 옛 IP 로 덮임 방지) · 대역 /25 · 게이트웨이 58.227.193.1 · DNS 210.220.163.82(C4).
- **tailscale = 두 번째 접속 길**: 두 서버 모두 tailscale 이 켜져 있으면 공인 IP 를 바꾸는 동안에도 tailnet IP 로 다시 붙을 수 있다(공인 IP 가 바뀌면 tailscale 도 잠깐 끊겼다 다시 붙음 · 몇 초인지는 미실측 · I1 전에 두 서버 tailnet 접속을 먼저 확인). .62 의 tailscale 은 I5 가 끝난 뒤에 끈다.
- `netplan try` 는 120초 안에 확인을 안 누르면 저절로 원래대로 돌아간다. 막히면 2분 기다린 뒤 원래 IP 로 다시 접속.
- 그래도 안 되면 하나로호스팅(02-6207-8862)에 재부팅 · 랜선 확인 요청 = 저장된 설정으로 올라온다.
- arping = 같은 대역 장비 · 게이트웨이가 옛 장비 주소를 기억해 길을 잘못 찾는 것을 바로 고친다(패키지 `iputils-arping`).

**§8-5 .57 켜기**
- 도커 넷(재시작 정책 원래대로) → MySQL `ready for connections` · PG `ready to accept connections` → 행 수 대조(R3) → pm2 넷(`pm2 resurrect` · 목록 확인) → **비토 에이전트 = I4 의 「나가는 주소 .62」 확인 뒤에만** 하나씩 enable · start → 로그에 게이트웨이 Ready · 결과 이어 받기(replay) · 폴링 상태 줄 확인 → 다음 에이전트 → QTmsg 11(Q8) → watchdog timer · pay-ingest-fw enable · start → cron 주석 풀기.
- 안전망 = 전환 뒤 .62 서버는 .57 IP 를 쓰므로, 누가 실수로 .62 에서 에이전트를 켜도 게이트웨이 허용 IP 가 .62 하나라면 붙지 못한다. **네 에이전트의 허용 IP 가 .62 하나인지는 미확인** → 전환 전에 비토 콘솔(에이전트 계정 화면)에서 확인해 §11 에 적는다.

**§8-6 전환 뒤 확인 (§2-5 전부 · 순서대로)**
**배포 판 · DDL 대조(R4)** = .57 `git -C /home/administrator/targetup-app rev-parse --short HEAD` = R4 값 · 최근 DDL 칸 존재(1112 기준 = `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'journeys' AND column_name = 'last_state_cursor_on';"` → 한 줄 · date · YES · 0행이면 C129-DDL-1 블록을 .57 에 · 칸이 없어도 에러는 안 나고 날짜형 시작 따라잡기만 조용히 꺼지는 종류라 이 칸이 아니면 못 잡는다 · 출처 = C129 세션 1112 전달).
**끊긴 동안 메우기** = .62(§8-2 시각 ~ I2) · .57(I3 ~ 백엔드 기동) nginx 접근 기록에서 `080callback` 줄을 뽑아 새 서버에 같은 GET 으로 다시 부름(나래 출처 IP 줄만 · 중복은 앱이 막는지 먼저 확인) · 결제 · 쇼핑몰 웹훅은 그 시간대를 상대 화면과 대조(E10).
웹 3도메인 200 · 로그인 OTP 문자 · API 1건 · 직접발송 1건(시험 계정) · 에이전트 4 폴링 · 게이트웨이 연결 · QTmsg bind ack · PAY 적재 · 싱크 1회 접수 · 본인인증 1회 · 080 콜백 · 백업 손 실행 1회(.59 원격 목록) · `nginx -t` · certbot 갱신 시험(`certbot renew --dry-run`) · 백엔드 감시 cron 1회 · 보안 감시 cron · 나가는 주소 `ip route get` 셋(.65 · .59 · KMC).

## §9 되돌리기

| 어디서 막힘 | 되돌림 |
|---|---|
| §8-2 ~ §8-3 | .62 자동 시작 원래대로 · 서비스 켬(IP 안 바뀜 · 데이터 그대로) |
| §8-4 I1~I2 | .62 서버에서 .62 를 다시 더함 → .63 뺌 → §8-2 의 역순으로 켬 |
| §8-4 I3 이후 · §8-6 실패(전환 뒤 30분 판단 창) | .57 서비스 멈춤 → .57 서버 IP 를 .57 로 되돌림 → .62 서버 IP 를 .62 로 → .62 서비스 켬. 전환 뒤 .57 이 받은 쓰기는 잃는다(밤 · 30분 창) |

## §10 전환 뒤

- .62 = .57 IP 로 1주 보관(서비스 · 자동 시작 꺼짐 · Q7) → INFRA §5 메모리 칸 시험 · §6 넥스서버 청구.
- 작업용 키(.62 root → .57 root) 지움 · .57 root 의 authorized_keys 정리 · .57 ufw 의 `22 ← 58.227.193.62` 임시 줄 지움.
- .62 = certbot.timer 꺼진 채 유지(도메인이 .57 서버로 갔으니 .62 갱신은 실패만 쌓임) · .57 = certbot.timer 켬 · 갱신 시험.
- tailscale 접근 규칙(Policies · General access rules)의 dst 에서 .62(100.88.72.107) 빼기(보관 끝난 뒤).
- tailscale = .62 `invito-1` 끄기(tailscaled disable) · 1주 보관 끝나면 관리 화면에서 기기 삭제 · 새 .57 기기 이름 확인.
- SERVERS.md · OPS.md 의 .62 / .57 설명 갱신 · 보안 장부 3 · 4 닫음 기록.
- 추가 과제(이전과 별개 · 1111 기록) = .57 의 SSD 1TB 를 `/backup`(로컬 DB 덤프 한 벌) 으로 쓸지(X12) · MySQL slow log 7.1G · binlog 17G 보관 설정 · 이상 행위 경보(보안 장부 8번) · 홈의 평문 비밀 파일 · 고객 데이터 SQL 덤프 정리(C2) · 23388 규칙 두 곳 소유(C4) · nginx sites-enabled 안 백업 파일 둘(C4) · targetup-mysql 11-10 저녁 재기동 원인(C1).

## §11 실측 기록

| 시각 | 무엇 | 결과 |
|---|---|---|
| 1111 20:38 | .57 옛 컨테이너 살아 있음(SSH 32656 · 26352 · ping) | 포맷 전 |
| 1111 20:44 | .62 상태 · 볼륨 · 폴더 크기(§1) | 기록 |
| 1111 20:50 | 하나로호스팅 답(§1) | 기록 |
| 1111 21:xx | 하나로호스팅 = 오늘 22:00 이전 포맷 · 설치 시작(Harold 전화) | |
| 1111 21:2x | C1 · C1-보충 · C2 수집(§3) | 기록 |
| 1111 21:19 | .57 옛 컨테이너 아직 살아 있음(SSH 32656 열림 · ping) | 포맷 전 |
| 1111 21:23 | 같음 | 포맷 전 |
| 1111 21:5x | C3 · C4 · C5 수집 | 기록 |
| 1111 22:1x ~ 22:4x | C6 · 원장 재점검(빠진 것 12) · C7 · C8 · **.62 목록 수집 끝** | 기록 |
| 1111 22:03 | .57 아직 살아 있음 | 포맷 전 |
| 1111 22:1x | 하나로호스팅이 RAID 구성 문의 → 디스크 개수 · 용량 확인 뒤 같은 용량 2개 이상이면 RAID1 · 1개면 단일(Harold 답) | |
| 1111 22:2x | 하나로호스팅 = 디스크 SSD 3TB + SSD 1TB · RAID1 불가 → 3TB 에 설치 · 스왑 30G · 분할은 하나로호스팅 제안안 · 1TB 마운트 안 함(Harold 승낙) | X6 · X11 · X12 |
| 1111 22:5x | **.57 설치 끝 · 분할 실측**: NVMe 3.6T(nvme0n1) = /boot/efi 1G · /boot 1G · 스왑 32G · `/` 3.6T(ext4 · 사용 2.6G · 여유 3.4T) · SATA SSD 931.5G(sda) = 분할 · 마운트 없음 · fstab = UUID 넷 → **용량 기준 통과** · 설치 디스크 = NVMe(.62 의 SATA 보다 빠른 쪽) · **호스트 이름 = `usomsms`(하나로호스팅 설정) → T2 에서 `invito` 로 바꾼다(tailscale 은 그 뒤)** | S0-1 일부 |
| 1111 23:0x | **S0-1 나머지**: Ubuntu **24.04.5** LTS(.62 = 24.04.3 · 같은 24.04 · X2) · 커널 6.8.0-149(.62 = 142 · X5) · 16스레드 · 메모리 62G(가용 61) · NIC = eno1 UP 58.227.193.57/25 · enp4s0 DOWN · 게이트웨이 .1 · .65 ping 0.27ms · 바깥 통신 됨 · Asia/Seoul · **uid 1000 = `usomsms`(하나로호스팅이 만든 계정 · /home/usomsms) → .62 의 administrator(1000)와 겹침 = X13** · dmidecode 없음 → S0-2 에서 설치 | S0-1 끝 |
| 1111 23:2x | S0-2 1차 = **apt 이름 찾기 실패**(`apt-get update` 는 됨 · 내려받기에서 `Temporary failure resolving` = DNS 가 들쭉날쭉 · 62 의 DNS 210.220.163.82 를 넣어 다시) · 접속 = `usomsms` 로 들어와 root · 세션 = 121.125.62.169 둘(하나로호스팅으로 보임 · 23:17) + 115.138.27.202 둘(Harold) · sshd = 22 · root 로그인 키만 · **비밀번호 로그인 켜짐 · 방화벽 없음**(인터넷에 비밀번호로 열림) → 먼저 비밀번호 교체 · ufw | |
| 1111 23:3x | DNS 원인 = .57 도 처음부터 210.220.163.82(.62 와 같은 DNS)를 쓰는데 **그 DNS 가 .57 의 질문에 SERVFAIL** → 이번 부팅 동안 8.8.8.8 · 1.1.1.1 로 바꿔 진행 · ufw 미설치(최소 설치) · 영구 DNS 는 T2(전환 뒤 .62 IP 를 쓰면 210.220.163.82 가 답하는지 · 답 안 하면 공용 DNS 를 뒤에 덧붙임 = X14) | |
| 1111 23:4x | **S0-0 통과** = DNS 8.8.8.8 · 1.1.1.1(이번 부팅) → archive.ubuntu.com 91.189.90.13 · 91.189.91.82 · 설치 = memtester 4.6.0 · smartmontools 7.4 · dmidecode 3.5 · ufw 0.36.2(+ iptables · nftables) · **ufw active = 22 ← 115.138.27.202(owner) · 180.226.236.94(office) · 그 밖 들어오는 것 거부** · 비밀번호 교체(usomsms · root · Harold) | S0-0 |
| 1111 23:5x | **S0-2 · S0-1 부품** = 설치 디스크 nvme0n1 **Crucial P3 Plus 4TB(CT4000P3PSSD8)** PASSED · Critical 0 · 매체 오류 0 · **사용 시간 26시간 · 쓴 양 7.64GB · 그런데 마모율 15%**(숫자가 서로 안 맞음 → 펌웨어 · 오류 기록 확인 대기) · 오류 기록 34건 · 비정상 종료 1 / sda **Samsung 870 EVO 1TB** PASSED · 재할당 0 · 마모 지표 100 · 쓴 양 약 1.03TB / 보드 = 제조사 · 모델 `Default string`(DMI 에 이름 없음 · 어드밴텍 여부 확인 불가 · 보드 일련번호 AKK3766179) / **메모리 = 삼성 32GB × 2(M378A4G43AB2-CWE · 일련번호 3471CA3A · 3471CA58) · 2933 MT/s · ECC 없음**(.62 의 「제조사 UNKNOWN」과 달리 정품 표기) / memtester = `locked` → Loop 1/1 시작 | S0-2 |
| 1111 23:5x ~ 00:0x | NVMe 자가 검사 = 지원 안 함(`Invalid Field in Command` · 오류 기록 34건도 같은 꼴 · 매체 오류 0 · 펌웨어 P9CR40A · 일련번호 2311E6BC9609) → 디스크 검증은 복사 해시 대조(K2 · K4)로 대신 · memtester 진행(Stuck Address · Random Value · Compare XOR ok) · **T1 = 임시 계정 setup 으로 들어와 usomsms 세션 전부 끊고 `usomsms` → `administrator`(uid 1000 · gid 1000 · 설명 invito · 홈 /home/administrator · 그룹 adm · cdrom · sudo · dip · plugdev · lxd(101) = .62 와 같음 · docker 988 은 도커 전에) · subuid · subgid 고침 · T2 일부 = 호스트 이름 invito · /etc/hosts · cloud-init `preserve_hostname: true`** | T1 · T2 |
| 1111 00:1x | administrator 로 새 접속 · `su -` 확인 → 임시 계정 setup 삭제(`no setup`) · memtester 진행 중 · 다음 = 복사 통로(.57 ufw 22 ← .62 임시 · .62 root 작업 키 → .57 root `from=` 제한) | T1 끝 |
| 1112 00:3x | 복사 통로 = .57 ufw 22 ← .62(mirror-from-62) · .62 root 키 `/root/.ssh/mirror57` → .57 root(`from="58.227.193.62"` 묶음) · 접속 시험 통과 · .57 에 rsync · arping 설치 · 수집 폴더 → `.57:/root/mirror-inventory-62/` | §7 전제 |
| 1112 00:4x | **T3 = 바깥 저장소 3(docker · nodesource · tailscale) + 키 + NodeSource 우선순위 · 자동 갱신 설정 복사 → docker 그룹 gid 988 먼저 → apt-manual 89 설치(신규 403)** · 판 고정 10 = containerd.io 2.2.1 · docker-ce/cli/rootless 29.2.1 · buildx 0.31.1 · compose 5.0.2 · model 1.0.10 · nodejs 24.22.2 · tailscale 1.104.5 · keyring 1.35.181 · Java 8u512 = .62 와 같음 · **시스템 계정 번호는 .62 와 다름**(crontab 990 · postfix 109/110 · _aide 989 · fwupd-refresh 987 · tss 105/104 · uuidd 107 = 패키지 설치 순서 탓 · 그 계정 소유 폴더는 복사하지 않으므로 동작 차이 0 · X15) | T3 |
| 1112 00:5x | 켜짐 대조(units-enabled) = .62 에만 = 우리 유닛 7(복사 전 · 정상) + **sysstat 3(T6 에서 /etc/default/sysstat 복사 뒤 켬)** / .57 에만 = **postfix(의존성으로 딸려 옴 · .62 없음 → 끔)** · **smartmontools(S0 점검용 · .62 없음 → 끔)** · ssh.service(.62 는 다른 기동 방식 · 접속 길이라 손대지 않음 · X16) · ssl-cert(무해) · memtester 진행 중 | T6 준비 |
| 1112 01:0x | postfix · smartmontools 끔 · **T4 = 전역 npm 이 .62 와 같음**(corepack 0.36.0 · npm 11.19.1 · pm2 6.0.14 · ts-node 10.9.2 · typescript 5.9.3 · typescript 는 기록에 없던 것) · **T5 = 도커 이미지 4 를 digest 로 받고 .62 와 같은 태그**(mariadb:10.11 be981e411332 · mysql:8 · mysql:8.4 a2d126916bc2 · postgres:15 98fe06b500b5 · redis:7-alpine 02f2cc4882f8 = .62 ID 와 같음) · 다음 = T6 /etc 는 「양쪽 /etc 전 파일 해시 대조」로 다른 파일만 골라 옮김(ufw · ssh 호스트 키 · sshd 설정 · netplan 은 전환 때 · 복사 통로 유지 때문) | T4 · T5 |
| 1112 01:1x | /etc 해시 대조 = 다른 파일 306(.62 2,687 중) → 옮김 51 + 폴더 7(letsencrypt · nginx · ops-alert · fonts · hanjul-chrome · /var/www · /var/lib/suricata) / 안 옮김 = OS 판 · 패키지 판 · 기계 차이(os-release · issue · fwupd · profile.d · update-motd · grub.d · ca-certificates.conf · apparmor 기본 몇 개 · 콘솔 · 키보드 · vm-tools · snapd · cloud-init 링크 · mtab · `apt/preferences.d.save`) → `.57:/root/stage62/`(454M · 561 파일) 로 먼저 받음 · memtester 37분 · Block Sequential 197/256 · FAILURE 0 | T6 준비 |
| 1112 01:2x | 위험 파일 확인 = grub(.62 = 메뉴 10초 · 1102 memtest 용 · 넣음 + update-grub) · login.defs(비밀번호 90일 · 새 비밀번호부터) · sysctl 90-hardening(리다이렉트 · dmesg · kptr · ip_forward 안 건드림 = 도커 영향 0) · modprobe(dccp · sctp · rds · tipc · usb-storage 막음) · sshd 90-hardening(X11 끔 · MaxAuthTries 3 · LogLevel VERBOSE · ClientAliveCountMax 2 = 지금 넣음) · **sshd_config 의 `PermitRootLogin no` 는 복사 통로(root 키)를 막으므로 전환 때** · journald(12G · 1년 · 2000파일) · 로캘 en_US.UTF-8 | T6 |
| 1112 01:3x | **T6 적용** = 임시 폴더 → 실제 자리(/etc 덮어쓰기 · nginx · letsencrypt 는 `--delete` 로 .62 와 같게 · ufw · sshd_config 뺌) · 유닛 다시 읽기 · /run/vito-agent · sysctl · 로캘 · 크롬 AppArmor · 글꼴 캐시 · update-grub · journald · sysstat 켬 · fail2ban · suricata 재시작 · certbot.timer 끔 · sshd -t · nginx -t 통과(ModSecurity 규칙 914) → `APPLIED` · fail2ban · suricata · sysstat · nginx active · 비토 에이전트 · pm2-administrator · pay-ingest-fw · certbot.timer disabled. nginx 「conflicting server name hanjul-flyer…」 경고 = sites-enabled 안 백업 파일 둘 탓 · .62 와 같은 꼴(C4 추가 과제) | T6 |
| 1112 01:4x | administrator crontab 5줄 = `#MIRROR#` 주석으로 넣어 둠(전환 때 `crontab -u administrator -l \| sed 's/^#MIRROR# //' \| crontab -u administrator -`) · **tailscale = .57 승인 · 이름 `invito-2` · 100.120.27.78**(tailnet 이름 정리: `invito` 100.98.116.90 = .65 게이트웨이 · `invito-1` 100.88.72.107 = .62 · `invito-2` = .57 · 헷갈리기 쉬움 → 관리 화면 이름 바꾸기는 선택) · 노트북 hosts 경보(안랩) = 테일스케일 MagicDNS 가 hosts 의 `TailscaleHostsSection` 을 기기가 바뀔 때마다 고쳐 씀(00:25 · 기기 5) → 「아니오」 | T2 · Q3 |
| 1112 02:0x | tailscale 로 .57 접속 = 처음엔 시간 초과 → tcpdump 0 패킷 = tailnet 접근 규칙(src 노트북 100.116.151.70 · 휴대폰 100.73.46.62 → dst .65 · .62 · tcp:22)에 .57 없음 → **dst 에 100.120.27.78 추가(Harold) → `ssh administrator@100.120.27.78` 접속 성공 = 두 번째 접속 길 확보** · §10 = 보관 끝나면 규칙에서 .62(100.88.72.107) 뺌 | Q3 · §8-4 전제 |
| 1112 00:4x | C129 세션 전달(Harold 지시) = .62 에 ddbea40c 배포(dist 00:07:33 · 재시작 00:08:47) · DDL C129-DDL-1(`journeys.last_state_cursor_on date NULL` · 00:1x) · 문서 커밋 58ae7d4d → §8-1 R4 · §8-6 대조 칸에 반영. K1 은 아직 전이라 1차 복사부터 이 판이 따라온다 | R4 |
| 1112 00:34(.57 시계) | 부하 점검(memtester 중) = load 1.1 · 메모리 사용 53G(검사 52G) · CPU 패키지 70℃ · 코어 53~70℃ · PCH 48℃ · NVMe 40~52℃ · 커널 오류 0(EDAC 안내 줄 하나 · 비 ECC 라 셀 수단 없음 = .62 와 같은 한계) · **실패 유닛 = systemd-networkd-wait-online**(꺼진 랜 enp4s0 을 기다리다 시간 초과 · 부팅 지연만 · 전환 때 netplan 정리 = X17) · memtester 오류 0 | S0 |
| 1112 01:0x | **S0-5 = 원격 관리 칩(BMC) 없음**(`/dev/ipmi*` 없음 · DMI 38 기록 없음) → 정전 뒤 자동 켜짐은 OS 에서 바꿀 길 없음 = **위험 기록** · 업무 시간에 하나로호스팅에 바이오스 「AC 전원 복구 = 켜짐」 요청(Q12) | S0-5 |
| 1112 아침 | **S0-3 memtester 통과**(52G · `Done.` · FAILURE 0) → 데이터 복사(K1) 착수 가능 · 다음 = 바이오스 「AC 전원 복구 = 켜짐」 하나로호스팅 요청(Q12 · 재부팅 동반) · K1 준비 = .62 볼륨 라벨 확인 → .57 에 같은 이름 · 라벨로 볼륨 생성 → rsync | S0 끝 |
| 1112 오전 | **.57 도커 볼륨 4 생성 = .62 와 이름 · 라벨 글자까지 같음**(`targetup_mysqldata` config-hash d5169859… · `targetup_pgdata` ff87eca1… · `targetup_redisdata` 732737a6… · 셋 다 project targetup · compose 5.0.2 / `3089db10…` = `com.docker.volume.anonymous` 빈 값) · 위치 = `/var/lib/docker/volumes/<이름>/_data` · K1 전 막힘 확인 = .57 비밀번호 로그인 켜진 상태(S0-4 대기)라 홈 `--delete` 로 authorized_keys 가 .62 것으로 바뀌어도 접속 길 유지 · 다음 = K1(.62 root `nohup` · 로그 `/root/k1.log`) | K1 준비 |
| 1112 06:50:00 | **K1 시작 = 속도 상한 없이**(실행 서버 = .62 확인 · `hostname -I` 58.227.193.62)(Harold 「새벽이니 제한 없이」 · 처음 낸 50MB/s 상한 판은 `pkill -f /root/.ssh/mirror57` 로 멈추고 다시) · **주의 = 두 서버 프롬프트가 같음(`root@invito`)** → 복사 · 전환 명령 전 `hostname -I` 로 어느 서버인지 확인 · 단계 시각 = 홈 07:01:40(11분 40초 · 14만 파일 · 27,277,752,789 B · 평균 38.97MB/s) · /opt 07:01:57(218,857,658 B · 12.5MB/s) · /root 07:02:00(114,281,570 B · 32.7MB/s) · PG 볼륨 07:04:05(8,202,216,352 B · 2분 5초 · **65.37MB/s = 큰 파일 속도**) · Redis 07:04:06(23,836 B) · 이름 없는 볼륨 07:04:06(61,463,886 B) · **MySQL 볼륨 07:26:35(75,002,880,939 B · 22분 30초 · 55.59MB/s)** · /var/log 07:28:03(5,247,448,249 B · 59.3MB/s) · **K1 끝 = 06:50:00 → 07:28:03(38분 3초) · 8회 rsync 전부 종료 코드 0 · 합 116,124,925,279 B** · 다음 = K2 | K1 |
| 1112 07:3x | **K2 1차**(.62 `rsync -n --checksum --itemize-changes` · 홈 31줄 · /opt 6줄 · 보내는 쪽 표시 = `<f`) = 운영 중 바뀌는 파일 35(오늘 QTmsg 로그 22 · pm2 로그 2 · watchdog json 시각 · pay-ingest-db 파일 3 · 비토 에이전트 저널 · 커서 4 · 폴더 시각 3 → K4 가 덮음) + **크기 · 시각 같고 내용만 다른 파일 2 = `backups/pg_targetup_20261106_030001.sql.gz.gpg` · `.cache/uv/archive-v0/I-NM6lXAKpQeIZ3a/numpy/_core/tests/data/umath-validation-set-log10.csv`**(바뀔 이유 없는 파일 · .62 읽기 비트 오류인지 .57 쓰기인지 가르는 중) · K4 의 기본 비교(크기 · 시각)는 이런 차이를 못 잡는다 → K4 뒤 해시 대조가 필수 | K2 |
| 1112 07:4x | **.62 해시 두 번(메모리 사본 → 그 파일 사본 비움 → 디스크에서 다시)** = gpg 백업(452,786,035 B) 두 번 같음 `bfea1ca0…7b8b11` / **numpy csv(68,922 B) = 메모리 사본 `570d4683…74fe2f` ≠ 디스크 `34e043fa…a2a860`** · 패키지 원래 해시(RECORD `NOBD-rOWI_FPG4Vmbzu3JtX9UA838f2AaDFA-waiqGA`) = 디스크 쪽과 같음 → **.62 메모리에 올라와 있던 파일 내용이 틀려 있었음(디스크는 맞음) = .62 메모리 결함의 운영 중 실물 증거**(보증 청구 근거 · INFRA-62-MEMORY-CRASH) · 두 파일을 .57 `/root/k2-cmp/` 로 보냄 → .57 쪽 해시 대조 | K2 |
| 1112 07:5x | **.57 쪽 = 두 파일 모두 메모리 사본 · 디스크 · .62 에서 보낸 것 세 해시 같음 · 바이트 차이 0**(gpg `bfea1ca0…` · csv `34e043fa…` = .62 디스크 · 원래 해시와 같음) → K2 가 「다름」으로 본 두 파일은 **.62 가 대조 순간 잘못 읽은 것 · .57 사본은 맞음**. 남은 구멍 = .62 메모리 사본이 틀린 채 남아 있으면 K1 복사 · K2 대조가 같은 틀린 내용을 읽어 「같음」으로 지나간다 → **K2 재대조 = .62 대상 파일의 메모리 사본을 파일마다 비운 뒤(`dd iflag=nocache count=0`) 같은 `rsync -n --checksum`** · 남아야 할 줄 = 운영 중 바뀌는 파일만 | K2 |
| 1112 08:08 ~ | K2 재대조 = 메모리 사본 비우기 끝 08:08:31 · 홈 대조 8분 50초 시점 .62 디스크 읽음 27,141,120,000 B(평균 약 51MB/s · 그 순간 10초 = 9MB/s) → **이 속도면 116GB 전 범위 대조 ≈ 38분 = K4 멈춤 시간에 그대로 얹을 수 없음** → K4 대조 범위는 K3 실측(회차마다 옮긴 파일 · 시간) 뒤 정함 | K2 · K4 |
| 1112 08:17:53 | **K2 재대조 결과(홈 08:17:48 · /opt 08:17:53 · 둘 다 exit 0)** = 운영 중 바뀌는 파일(오늘 QTmsg 로그 22 · pm2 로그 2 · watchdog json 시각 · pay-ingest-db 3 · 비토 에이전트 4대 저널 · 커서 8 · 새 업로드 xlsx 1) + **크기 · 시각 같고 내용만 다른 바뀔 리 없는 파일 44**(홈 43 · /opt 1 = 백업 gpg 4 · gz 3 · 크롬 · puppeteer · prisma · llvmlite 바이너리 · npm 캐시 3 · 옛 pm2 · QTmsg 로그 9 · ojdbc7.jar · 비토 에이전트 바이너리 2 · pos-agent.exe · sync-agent-1.5.7.exe · 업로드 이미지 4 · 문서 · 소스 몇 · /opt/hanjul-chrome/156…/chrome) · 1차 K2(메모리 사본 그대로 읽음)에서는 「같음」이던 파일들 → 어느 쪽이 틀렸는지 미판정 · 판정 = 양쪽에서 파일마다 메모리 사본 비우고 두 번 읽기 + 원래 값이 있는 파일(npm 캐시 = 파일 이름이 sha512 · gz = `gzip -t`) | K2 |
| 1112 08:25:50 ~ 08:35:13 | **.62 판정(낮은 우선순위 idle · sda = mq-deadline)** = 44개(2.8GB) 디스크 두 번 읽기 모두 같은 값 · npm 3 ok · gz 3 ok → **.62 디스크가 맞고 .57 의 44개가 틀린 사본**(K1 때 .62 가 읽는 순간 메모리에서 틀린 것 · 증거 = INFRA-62-MEMORY-CRASH §2 1112) · **남은 일(외출 뒤)** = ① 44개 다시 받기(.62 메모리 사본 비움 → `rsync --checksum --files-from=/root/k2-static.txt` → 비우고 재대조 0) ② **DB 볼륨도 같은 위험**(K1 의 83GB 중 바뀌지 않는 파일은 K4 가 다시 안 옮김) → 전환 전 낮은 시간에 볼륨도 같은 재대조 · 다른 파일 다시 받기 ③ K4 대조 = 같은 방식 | K2 |
| 1112 08:4x ~ 08:5x | **.62 점검(Harold 외출 전)** = 비토 에이전트 4 active(Restart=always · NRestarts 0/0/1/0) · 감시 타이머 1분 · 도커 4 running(MySQL RestartCount 9) · pm2 4 online(백엔드 ↺48 = 00:08 배포 뒤 그대로) · 백업 04:28:49 성공 · 백엔드 감시 cron 1,364회 · dist 감시 cron 6,283회(로그의 `Permission denied` = 10-09 이전 옛 줄) · 커널 SIGSEGV · 하드웨어 오류 0(11-11 ~) · PG 손상 = 11-11 09:28 건뿐 · 보안 감시 = 재부팅 필요 29일째 1건 · **pm2-administrator.service = enabled · inactive**(pm2 데몬이 systemd 밖 → 데몬이 죽으면 백엔드 감시는 문자만 · 되살림 없음 · dump 11-10 18:37 = 지금 앱 넷 구성(실행 파일 · 실행기 · 폴더)과 같음 → 부팅 되살림은 맞는 구성) · **MySQL 페이지 손상 6번 매번 다른 페이지(INFRA §2)** · 컨테이너 env 의 root 비밀번호로 접속 거부(값이 바뀜 · 전환 밤 행 수 대조에 쓸 접속 계정 미정 → R3 전에 정함) · 다음 = .57 사본 `innochecksum`(읽기 전용 마운트) | .62 점검 |
| 1112 08:46:42 ~ 08:48:21 | **.57 MySQL 사본 페이지 검사** = mysql:8.4 이미지에 `innochecksum` 없음 → 임시 `ubuntu:24.04` 컨테이너 + `mysql-server-core-8.0`(8.0.46 · 볼륨 읽기 전용 · 끝나고 이미지 지움 · .57 본체 설치 0) · 대조본(1바이트 바꿈) = `Fail: page 3 invalid` · **143 파일(ibd 140 · ibdata1 · undo 2) 모든 페이지 정상 · 약 1분 30초** → ① K1 의 MySQL 사본은 페이지 단위로 깨끗 ② 11-09 ~ 11-10 손상 기록 페이지도 디스크엔 정상 ③ **K4 뒤 MySQL 대조 = .57 `innochecksum` 전체(1분대 · .62 부하 0) + 바뀐 파일만 해시 대조** 로 줄일 수 있음 · PG 는 데이터 체크섬 켜짐 여부 확인 뒤 정함 | K2 · K4 |
| 1112 08:49:37 ~ 08:59:06 | **K2 닫힘(홈 · /opt 의 바뀌지 않는 파일)** = 44개 다시 받기(.62 메모리 사본 비움 · idle · `--checksum --files-from=/root/k2-static.txt` · exit 0 · 보냄 44 · 08:53:31) → 다시 비우고 재대조 exit 0 · **다른 파일 0**(폴더 시각 1줄뿐 · 08:59:06) | K2 |
| 1112 09:0x | **K3 예약(Harold 「예약으로 걸어 놓자」)** = .62 `/root/k3.sh`(K1 과 같은 범위 · `--itemize-changes` · idle 우선순위 · 단계마다 종료 코드 기록) · `systemd-run --unit=k3-mirror --on-calendar="2026-11-12 22:00:00"`(임시 타이머 · 재부팅하면 사라짐) · 회차 2 = 22:00 1회차(K1 뒤 하루치 변경) → 끝나자마자 2회차(1회차 도는 동안 바뀐 것 ≈ 전환 밤 K4 분량) · 로그 `/root/k3-1.log` · `k3-2.log` · 다음 날 = 옮긴 파일 대조(.62 메모리 사본 비움) + .57 MySQL `innochecksum` · **예약 확인 = `bash -n` 통과 · `k3-mirror.timer` NEXT Thu 2026-11-12 22:00:00 KST**(취소 = `systemctl stop k3-mirror.timer`) | K3 |
| 1112 09:1x | **.57 PG 사본 `pg_controldata`** = pg_control 1300 · cluster state `in production`(켠 채 복사) · **Data page checksum version 0 = PG 데이터 체크섬 꺼짐** → MySQL 처럼 .57 혼자 페이지 검사 불가 → PG 대조 = .62 메모리 사본 비우고 `rsync -n --checksum`(볼륨 8.2GB ≈ .62 읽기 3분 · K4 멈춤 시간에 넣음) + 전환 뒤 .57 에서 amcheck(`bt_index_check` · `verify_heapam` · 1111 과 같은 방식) | K4 |
| 1112 08:5x ~ 09:4x | **.62 PG 손상 발견 · 수리**(메트로시티 싱크 실패 1건에서 시작 · 경위 · 수리 원문 = INFRA-62-MEMORY-CRASH §2 1112 줄) = `idx_customers_phone` · 구매 유일 색인 · 구매 날짜 1 · 구매 중복 2 · cdp 1행 · customer_stores 한 페이지 6행 → 전부 고침 · 재점검 0 · **미러 영향** = K1 사본(.57)에는 고치기 전 페이지가 들어 있다 → 오늘 밤 K3 · 전환 밤 K4 가 바뀐 PG 파일을 다시 옮긴다 · **전환 전 .62 DB 전체 점검(2분 반) 한 번 더 · 전환 뒤 .57 전체 점검 = §10 에 넣음** | K4 · §10 |
| 1113 02:4x ~ 02:5x | **밤사이** = K3-1 22:00 시작 · 홈 22:33:47(75 파일 · 220,858,942 B · 33분) · /opt 22:33:47 · /root 02:37:10(15 파일 · 4시간 = idle 우선순위가 바쁜 디스크에 밀린 것으로 보임 · 미검증) → **K3 시간은 K4(서비스 멈춘 뒤 · 보통 우선순위) 추정에 못 씀** · PG 감시 13:30 bad 1 → 19:30 bad 2 → 01:31 bad 4(`idx_customers_phone` 구조 재손상 · `agency_send_recipients_pkey` 구조 · `idx_purchases_company_created_id` 행 (19820,13) 항목 잃음 · `idx_cdp_events_company_occurred` 행 (4617,4) · 문자 3통 Harold 받음) → 판정(중복 0 · 행 값 정상 · 색인 항목 없음) → REINDEX CONCURRENTLY 4 → 02:53:54 전체 bad 0 / bad 0 · **Harold 결정 = 오늘(1113 금) 밤 전환 확정(「무조건 오늘 밤 · 주말 = 발송 최소 · 대응 최적」) · 점검 간격은 6시간 그대로(Harold 「2시간은 의미 없다」)** · KVM = 앞으로도 없음(1111 하나로호스팅) | 결정 |
| 1112 09:44 | **.62 PG 손상 감시(Harold 「네, 걸어 줘」) · 설치 확인 = `bash -n` 통과 · `pg-amcheck.timer` NEXT 13:30:00 · 시험 실행 09:44:18 → 09:44:59(41초) `rc=0 btree checked 1100 bad 0 / heap checked 533 bad 0`** = `/root/pg-amcheck.sh`(색인 전부 `bt_index_check(…, true)` · 분할 표 색인 제외(relkind i) · 표 전부 `verify_heapam` · 대상마다 COMMIT · lock_timeout 2s) → `/root/pg-amcheck.log` 한 줄 · BAD · ERR(잠금 대기 제외)면 `ops-alert` 문자 · 메일 · `systemd-run --unit=pg-amcheck --on-calendar="*-*-* 01,07,13,19:30:00"`(K3 22:00 · 백업 03:00 · 싱크 00:00 과 안 겹침 · 임시 타이머) · 전환 때 §8-2 ② 에서 끔 · 전환 뒤 .57 에서는 값 대조(수신동의 ↔ 080 원장 · 잔액 ↔ 원장 합계)까지 §10 | 감시 |
| 1111 22:14 | **.57 끊김 = 포맷 · 설치 시작**(Harold 확인 · 바깥 실측 = 32656 · 22 닫힘 · ping 응답 없음) | |
| 1114 21:1x ~ 21:45 | **전환 전 확인(Harold 「진짜 꼼꼼하게 여러번」)** | 스크립트 = .62 `/root/sw62.sh`(status · stop · k4 · verify · undo) · .57 `/root/sw57.sh`(status · start · stop · v2 = 에이전트를 하나 켜고 로그에 `GW 연결 성공` 이 찍혀야 다음 · 40초 안에 없으면 멈춤) · nginx · letsencrypt 내용 같음 · 시스템 설정(유닛 · 드롭인 · 비토 env · tmpfiles · fail2ban · sysctl · 글꼴 · /var/www) 내용 같음 · DNS = 두 서버 210.220.163.82 · .57 에서 풀림(1111 의 SERVFAIL 재현 안 됨) · tailscale 두 서버 22 열림 · **MySQL 볼륨 중 K1 뒤 안 바뀐 292 파일 52G 해시 대조 = 차이 0**(켠 채 · 낮은 우선순위 · 7분) · 건너가는 길 = .57 ufw `22 ← 58.227.193.63` 추가 · .57 root 작업 키 `from=` 에 .63 추가 · 판정 21:45 = loading 0 · 3시간 안 예약 0 · 에이전트 넷 lastFetchCount 0 · QTmsg 1 ~ 11 미수거 0 · 12번 100:8 · 비토 100 = 13번 56 · 14번 99,007 · 15번 2 · 16번 1 · HEAD a7426275 · 최근 10분 요청 317건 33곳(/api/dm/v 3곳 · /api/cdp/inapp 21곳 · 우커머스 웹훅 6곳 · 나머지 스캐너 · 화면 작업 요청 없음) |
| 1114 21:50:47 ~ 21:50:59 | **§8-2 멈춤**(안내 창은 23:00 이었으나 Harold 「접속 전혀 없는 거 같은데 그냥 빨리」 · 「시작하자」) | cron 0 · pm2 넷 stop · 에이전트 넷 무손실 정지 표식(`lossless shutdown quiesce 완료` · Deactivated) · QTmsg 0 · PG `database system is shut down` · 통계DB · Redis exit 0 · **MySQL = 종료 신호 0.5초 뒤 `InnoDB Assertion failure: buf0buf.cc:1203` · signal 6 · exit 2**(로그 「하드웨어 이상으로도」 · 새 장비 첫 기동에서 복구 줄 없음 · 오류 0) |
| 1114 21:53:23 ~ 21:55:59 | **K4** | 여덟 구간 rc 0 · 156초 · 1,151 파일 |
| 1114 21:57:54 ~ 22:04:37 | **K4 해시 대조** | PG 전체 · Redis · /opt · MySQL 바뀐 58 파일 28G(188초) · 홈 바뀐 8,394 파일 + 전체 크기 · 시각 → **크기 · 시각 같고 내용만 다른 파일 4 = PG `base/16384/16991`(167MB) · `binlog.000231` · `233` · `235`(각 1.07GB) · .57 사본이 틀렸던 것(고치기 전 사본 해시 ≠ .62 디스크를 따로 두 번 읽은 값)** → 메모리 사본 비우고 `--checksum` 으로 다시 보냄 → 넷 다 같음 · .57 `innochecksum`(8.0.46) 143 파일 bad 0 · 해시 대조가 없었으면 넷은 틀린 채 운영에 들어감(INFRA-62-MEMORY-CRASH 증거) |
| 1114 22:05:31 ~ 22:05:34 | .57 MySQL 시험 기동(IP 교체 전) | InnoDB 1초 · `XA crash recovery` 줄 없음 · ERROR 0 · `ready for connections` |
| 1114 22:06 ~ 22:11 | **§8-4 I1 ~ I4**(문구가 뜨면 Enter · I3 · I4 는 옛 장비 .63 창에서 `ssh -t` 로 건너감) | I1 옛 장비 +.63 · `.63 → .57` 건너가기 확인 / I2 .63 으로 새로 접속한 창에서 .62 뗌(주 주소 제거 · 창 유지 · `promote_secondaries` all 0 · eno1 1) / I3 새 장비 ufw 80 · 443 허용 · 3000 · 9001:9011 거부 → +.62 → `arping -U` / I4 `.62` 주소로 건너가(HostKeyAlias 로 새 장비 키 대조) .57 뗌 → `ip route get` .65 · .59 src = .62 · 바깥 DNS 풀림 |
| 1114 22:11:31 ~ 22:15:48 | **§8-5 켜기** | pay-ingest-fw(DOCKER-USER 6) → 도커 넷 → PG 고객 2,378,967 · 캠페인 34,242 · C133 표 3 → pm2 online 5(22:11:47) → **에이전트 01 실패 = `/var/lib/bito-agent-bootstrap/hanjul01` 없음(226/NAMESPACE · 유닛이 가리키는 폴더인데 복사 범위에 /var/lib 가 없었음 · 준비 때 유닛 해시와 실행 파일만 대조)** → 스크립트가 거기서 멈춤 → 폴더를 옛 장비에서 옮김(대조 차이 0) + `/var/log/bito-agent` 를 `/var/log-from-62` 에서 제자리로 → 에이전트 넷 `GW 연결 성공`(22:15:37 ~ 43) · QTmsg 11 · cron 5 · **끊김 = 웹 · API 21분(21:50:47 ~ 22:11:47) · 발송 경로 25분** |
| 1114 22:17 ~ 22:28 | **§8-6** | hanjul.ai · sys.hanjullo.com 200 · app.hanjul.ai/ 404(API 전용 · 전환 전 값 미측정) · 로그인 됨(Harold) · HEAD a7426275 · `last_state_cursor_on` 있음 · **새 장비 PG amcheck = btree 1106 bad 0 / heap 537 bad 0** · PAY .54 · .58 mins_ago 0(.65 = 11:32 그대로) · 080 콜백 끊긴 동안 0 · 싱크 유입 · 우커머스 웹훅 3곳 유입(전환 전 6곳 · 나머지 관찰) · MySQL 큐 = 21:45 와 일치(14번 100 이 6 줄고 결과로 넘어감 · 16번 +3) · 에이전트 연결 = .65:443 여덟 · .65:9443 넷(§2-5 E2 의 9090 은 틀린 값) · QTmsg 중계 22 · certbot dry-run 다섯 도메인 성공 · 백엔드 감시 · dist 감시 cron 분마다 실행 · `/api/cdp/inapp` 은 멈추기 4분 전 21:46 에 스스로 끊김(끊긴 동안 502 0 · 원인 미확인 · 다음 날 관찰) |
| 1114 | 런북과 다르게 한 것 | R3 표별 행 수 = 멈춘 데이터 전체 해시 대조 + 큐 상태 분포 대조로 대신 · S16 호스트 키 = 옮기지 않음(노트북 known_hosts 에서 .62 줄 지움 · 새 장비 지문 `SHA256:7rnZi5…`) · 시작 시각 = 안내 23:00 보다 앞(21:50) |
| 1114 22:3x | 시험 발송 | Harold 시험 계정 직접발송 1건 = 휴대폰 도착(새 장비 발송 경로 전체) |
| 1114 22:4x | **I5 + 옛 장비 보관** | 옛 장비 nginx stop · disable → +.57 → 노트북에서 .57 로 새 접속(지문 `SHA256:L1oT1a…`) → .63 뗌 → **최종 = 새 장비 58.227.193.62(i7-10700) · 옛 장비 58.227.193.57(제온 6325P) · .63 빈 채(하나로호스팅 반납 통보 대기)** · 옛 장비 = pm2 앱 0 · java 0 · 도커 0 · cron 0 · 유닛 disabled(통계DB 방화벽 규칙만 남음) |
| 1114 22:5x | **복사 범위 밖 빠짐 점검**(두 장비의 `/var/lib` · `/usr/local` · `/srv` · `/opt` · cron.d · cron.daily · sudoers.d 목록 대조) | 옛 장비에만 = `/var/lib/bito-agent-canary`(106M) · `bito-agent-control`(133M) · `vito-owner-kits`(308K) → 옮김(대조 차이 0) · `/var/lib/bito-watchdog` 는 새 장비 감시가 새로 쓰는 중이라 덮지 않음 · 나머지 같음 · 에이전트 감시 22:37 「judged 정상」 · **다음 이전 때 = 유닛이 가리키는 경로 전수 + 복사 범위 밖 폴더 목록 대조를 전환 전에** |
| 1114 23:0x | **§10 정리(일부)** | 새 장비 ufw 22 임시 줄 셋(.57 · .63 · mirror-from-62) 지움 → 22 = owner · office 둘 · root authorized_keys 0줄(작업 키 지움 · 지우기 전 사본 `/root/authorized_keys-before-cleanup`) · 작업 키 파일 두 장비에서 지움 · 새 장비 sshd = root 로그인 키만(키 0) · 비밀번호 인증 켜짐(Q2 미결) |
| 1114 밤 기준 남은 것 | | .63 반납 통보(하나로호스팅 · 업무 시간) · 03:00 백업 결과(.59) · 00:00 메트로시티 싱크 · 본인인증 1회 · 인앱 요청 재유입(21:46 에 끊긴 원인 미확인) · 우커머스 6곳 유입 · 값 대조(수신동의 ↔ 080 원장 · 잔액 ↔ 원장 합계) · 비토 콘솔 허용 IP · sshd 맞춤(PermitRootLogin · Q2 비밀번호 로그인) · 옛 장비 tailscale 끄기 · tailnet 접근 규칙 · 통계DB 방화벽 허용 목록의 .57(이제 옛 장비) · 옛 장비 1주 보관 뒤 처리(INFRA §5 · §6) · OPS 문서의 .62 설명 |
| 1116 07:3x ~ 07:4x | **전환 뒤 점검**(Harold 「서버 이관하고 그 뒤 동작들 문제없고 전체 괜찮은지」 · 새 장비 읽기 명령 셋 · 바깥 실측) | 정상 = 커널 오류 0 · 비토 에이전트 넷 running · nginx · pay-ingest-fw · fail2ban active · certbot.timer enabled · active(인증서 세 도메인 2027-01-05 만료 · 51일) · pm2 앱 넷 online(백엔드 ↺4 = 1115 ~ 1116 배포 · ENV 재시작 넷) · 도커 넷 Up · 오늘 nginx 5xx 0 · 발송 단계에 멈춘 캠페인 0 · 11-15 직접발송 73건 37,927 발송 · 인앱 11-15 156건(전환 전 하루 65 ~ 298) · 우커머스 매일 4몰(전환 전후 같음) · 080 수신거부 40시간 147 · 싱크 = 메트로시티 00:27 · 이새 07:30(아난티 = 09-02 부터 꺼짐 · Harold 「계속 오프라인」) · 감시 cron 둘 분마다 실행(dist 감시 로그의 Permission denied 119,124줄 = 파일 수정 시각 10-09 = 옛 줄) / **이관이 만든 것** ① 새 장비 administrator 가 docker 그룹에 없었음(옛 장비 = 있음 · §3 C1 기록) → **11-15 03:00 백업 실패**(라인 54 = PG 덤프 · 608B) · 08:30 백업 감시 문자 · 메일 → 1115 15:4x `usermod -aG docker administrator`(C135 DDL 때 발견) → 11-16 03:05 백업 성공(PG 787MB · MySQL 570MB · .59 전송 = E5 확인) ② **AIDE 검사 기준 DB 없음**(`/var/lib/aide` 빈 폴더 · X10 미처리) → dailyaidecheck 매일 실패(11-13 ~) ③ 점검 명령을 root 셸에서 돌려 root 쪽 빈 pm2 데몬이 생김(1116 07:37:51 · 정리 대상) / 이관과 무관 = 여정 단계 캠페인 sending 고정 · 5분마다 「적재 중 표식 정리 실패 campaign=998900e1」(전환 전부터 · BUGS B-1114-1 · C134 배포로 닫힘) |
| 1116 07:5x | root pm2 데몬 정리 | `PM2_HOME=/root/.pm2 pm2 kill` → 남은 데몬 = administrator 하나(1114 22:11:36) |
| 1116 08:0x | AIDE 확인 | AIDE 0.18.6 · `/usr/sbin/aideinit` 있음 · DB = `/var/lib/aide/aide.db`(out = `aide.db.new`) · 매일 점검 01:50 + 최대 2시간 · 규칙 파일 212개 = 패키지 기본(직접 만든 제외 규칙 0 · 옛 장비도 같은 기본 규칙으로 초기 색인 = SERVERS.md) → 기준 DB 를 같은 기본 규칙으로 만든다 · 1116 22:00 예약(`aide-init-1116` · 낮은 우선순위 · 로그 `/root/aideinit-1116.log`) · 매일 보고가 시끄러우면 제외 규칙은 따로(이관과 별개) |
| 1116 08:1x | 옛 장비와 견줄 실측(Harold 「메모리크래시 서버에 비해서」) | 전환 뒤 SIGSEGV · segfault · machine check = 저널 0 · pm2.log 0 · hs_err 0 · 도커 넷 재시작 0(1114 22:11 부터) · 에이전트 넷 NRestarts 0 · NVMe SMART = Critical Warning 0x00 · 여분 100% · 마모 15% · 쓴 양 409GB · **켜진 시간 129시간(1111 설치 때 26 → 날짜만큼 늘어남 = 숫자가 제대로 세짐 · 디스크 자체는 설치 무렵부터 쓴 것)** · 매체 오류 0 · 오류 기록 36(설치 때 34 · 지원 안 하는 명령 기록) · 불안전 종료 1(그대로) · **`/root/pg-amcheck.sh` 가 새 장비에 없음**(옛 장비 6시간 점검 타이머는 전환 때 끔 · 새 장비 손상 감시 0) |
| 1116 08:2x | 새 장비 PG 손상 점검(옛 장비 `pg-amcheck.sh` 와 같은 방식 · 새 파일 `/root/pg-amcheck-new.sql` · 색인 `bt_index_check(…, true)` · 표 `verify_heapam` · 대상마다 COMMIT · lock_timeout 2s) | **btree 1108 bad 0 / heap 539 bad 0 / 잠금 건너뜀 0 · 41초**(전환 밤 1106 / 537 bad 0 → 34시간 뒤도 0 · 옛 장비는 11-12 고친 뒤 하루 안에 4곳 재손상) |
| 1116 08:02 | **새 장비 PG 손상 감시 설치**(Harold 「네, 걸어 주세요」) | `/root/pg-amcheck.sh`(점검 SQL = `/root/pg-amcheck-new.sql` · 결과 한 줄 `/root/pg-amcheck.log` · rc ≠ 0 · 요약 없음 · BAD · ERR · bad 가 0 이 아니면 `ops-alert` 문자 + 메일 · 제목 `[hanjul] DB corruption check`) · 영구 유닛 `/etc/systemd/system/pg-amcheck.service`(oneshot · Nice 10 · 입출력 낮은 우선순위) + `pg-amcheck.timer`(01 · 07 · 13 · 19:30 · enabled = 재부팅 뒤에도 남음) · `bash -n` 통과 · NEXT 13:30 · 시험 실행 08:02:48 = rc 0 · btree 1108 bad 0 / heap 539 bad 0 · 끄기 = `systemctl disable --now pg-amcheck.timer` |
| 1116 11:1x | **옛 장비(HP) 메모리 점검용 종료**(Harold 「메모리점검 요청한거 해줄라고 · 서버 종료좀 해달라고」 · 옛 장비 root 창) | 확인 = `hostname -I` 58.227.193.57(+ tailscale 100.88.72.107 · 도커 브리지 · .62 없음) · DMI HPE · ProLiant DL20 Gen11 · SGHD38FH9L · 저장 설정 `/etc/netplan/50-cloud-init.yaml` 주소 .57/25 하나(게이트웨이 .1) · `99-disable-network-config.cfg` 있음 = 다시 켜도 .57(운영 .62 와 충돌 없음) → 시리얼 · 주소 조건이 맞을 때만 끄는 한 줄로 `shutdown -h now` **11:15:45** · SSH 끊김 · 바깥 확인 = hanjul.ai 200(58.227.193.62) · .57 ping 3/3 무응답 |
| 1116 기준 남은 것 | | AIDE 기준 DB 결과(1117 아침 = 로그 끝 줄 · `/var/lib/aide/aide.db` · 그날 dailyaidecheck 결과) · .63 반납 통보 · 본인인증 1회 · 값 대조(수신동의 ↔ 080 원장 · 잔액 ↔ 원장 합계) · 비토 콘솔 허용 IP · sshd 맞춤(PermitRootLogin · Q2 비밀번호 로그인 · 22 는 owner · office 두 주소만 열림) · 옛 장비 tailscale 끄기 · tailnet 접근 규칙 · 통계DB 방화벽 허용 목록의 .57 · 옛 장비 = 1116 11:15 메모리 점검 위해 꺼짐 → 점검 결과 · 넥스서버 청구(INFRA §5 · §6) · OPS 문서의 .62 설명 |
