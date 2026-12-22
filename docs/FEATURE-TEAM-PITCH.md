# FEATURE-TEAM-PITCH — Team 한줄로 제안 페이지(C192)

| 시점 근거 | 내용 |
|---|---|
| 1216 C192-H1 · 21a39509 | 켠 업체 헤더 메뉴 · psy5868 사무실 IP 제한 · 열람 기록 |
| 1216 C192-G1 | 페이지 파일 서버에 올림(~/pitch-pages/team-pitch.html · sha256 7786f39c…e32e · 19,365,057 B) |
| 1216 C192-H2 · 45a1c63f | 감시 셋(막힌 시도 기록 · 문자 · 페이지 저장 · 인쇄 · 복사 막기 · 시도 기록 · 주소 = 서명 값) |

배포 · 결과 = `status/DEPLOY-LEDGER.md` C192-H1 · G1 · H2 · 카드 = `status/STATUS-FEED.md` C192. 이 문서는 구조 · 불변 원칙 · 운영 방법을 소유한다.

## 1. 한 줄

슈퍼관리자가 켠 업체의 hanjul.ai 헤더에만 「Team 한줄로」 메뉴가 생기고, 누르면 새 창으로 Team 한줄로 제안 페이지(모션 · 우리 영상 다섯 · Team 화면 10장 · 한 파일)가 열린다. 제한 계정(psy5868)은 사무실 IP 에서만 메뉴가 보인다. 누가 · 어디서 · 얼마나 봤는지, 막힌 시도, 페이지 안 저장 · 복사 시도를 감시 기록에 남긴다.

Harold 원문(1216) = 「슈퍼관리자에서 설정으로 열어주는 업체만 헤더에 메뉴」 · 「자동닫힘은 없애야해 그냥 psy5868 << 이놈만 외부IP 에서 접속하면 그 메뉴가 안보이면 그만이야 … 나머지업체들은 전부 기록만 상세하게」 · 「감시는 완벽해야한다」 → 「셋 다 만들어」.

## 2. 불변 원칙

1. **판정 = `utils/team-pitch.ts:teamPitchAccess` 한 곳.** 메뉴 보임 · 주소 발급 · 페이지 내주기가 모두 이 함수를 지난다. 식 = 켠 회사 AND (제한 계정 아님 OR 사무실 IP OR 외부 허용 켬). 설정 파일을 못 읽으면 아무 회사도 안 켠 것으로 본다(닫힌 쪽). 거절 사유 = `teamPitchRefusal`(켠 회사 · 제한 계정 · 사무실 밖 = `outside` · 그 밖 = `closed`).
2. **외부 허용 = 끌 때까지 그대로.** 자동으로 닫히지 않는다(Harold 1216).
3. **제한 계정 = ENV `TEAM_PITCH_RESTRICTED_IDS`(기본 `psy5868`).** 감시 대상 목록 `WATCH_LOGIN_IDS` 와 따로 둔다. 사무실 = `WATCH_OFFICE_IPS`(`watch-alert.ts:isOfficeIp`).
4. **문자 = 제한 계정만 · 다른 업체 = 기록만.** 받는 번호 = 대표 번호(`watchAlertPhones`) · 같은 사건 · 계정 · IP 마다 30분에 한 번(`PITCH_ALERT_COOLDOWN_MS` · dedupKey `watch:team-pitch:<사건>:<계정>:<IP>`).
5. **주소 = 서명 값(JWT HS256 · 키 = JWT_SECRET 파생 `team-pitch-view:` · 누구 · 받은 IP · 1분 · jti · 프로세스 시작 값).** 받은 IP 에서만 · 한 번만 열린다. 재시작 전에 받은 주소 = 「시간 지난 주소」. 서명이 맞으면 시간이 지나도 누구 주소인지 읽는다(`readTeamPitchTicket`) = 막힌 시도도 주인 이름으로 기록된다. 쓴 주소 기억 = jti 만 · 끝 시각까지.
6. **신호 신분은 열람이 된 페이지에만.** `openTeamPitchView` 가 판정 통과 + 열람 기록 성공 뒤에만 발급해(scope `team_pitch_signal`) 내주는 페이지 스크립트에 넣는다. 열람 주소 · 열지 못한 주소로는 신호 문이 404. 끝 시각이 없다(미팅 내내 띄워 둔 페이지의 시도도 기록 · Codex 3R 지적 불수용 · 4R 확인).
7. **열람 기록 실패 = 페이지를 내주지 않는다(503).** 막힘 · 시도 기록은 던지지 않는다(응답 꼴이 기록 성공에 따라 바뀌지 않게). 회사 이름 읽기 실패 = 빈 이름으로 기록 · 문자는 그대로.
8. **보호는 서버가 내줄 때 끼운다(`guardTeamPitchPage`).** head 맨 앞 = 보호 글자 · 스크립트, body 맨 앞 = 워터마크 덮개. 페이지 파일을 다시 올릴 필요가 없다.
9. **못 막는 것 = 화면 캡처 · 휴대폰 촬영 · 브라우저 메뉴의 「다른 이름으로 저장」 · 사무실 PC 원격 접속.** 워터마크(계정 · 시각 · IP)가 화면 전체 한 겹 · 화면 사진마다 한 겹으로 남는다.
10. **페이지 파일 = `pitchDir()/team-pitch.html`(서버 `~/pitch-pages/team-pitch.html`).** `/api/pitch` 공개 읽기는 32자 이름만 열어 이 파일은 거기서 안 열린다. 설정 = 같은 폴더 `team-pitch-settings.json { companies, externalAllow }`(DDL 0 · 쓰기는 파일 안에서 줄 세움 · 없으면 빈 설정).

## 3. 파일별 소유

| 파일 | 소유 |
|---|---|
| `packages/backend/src/utils/team-pitch.ts` | 설정 읽기 · 쓰기 · 판정 · 거절 사유 · 주소 발급 · 쓰기 · 읽기 · 신호 신분 · 페이지 보호 · 열람 · 막힘 · 시도 기록 · 문자 · 기록 읽기(감시 기록 표) |
| `packages/backend/src/routes/team-pitch.ts` | 배선만 · view(GET 주소 · POST 신호) · menu · open · admin(settings · companies/:id · external · opens · visits) |
| `packages/backend/src/app.ts` | view = helmet · 본문 파서 앞(278줄) · 사용자 문(513줄) · 관리자 문 = /api/admin 앞(576줄) |
| `packages/backend/src/utils/watch-alert.ts` | pitchDir · 사무실 IP · 회선 주인 · 기기 · 응답 정책(PITCH_RESPONSE_HEADERS) · 30분 간격 |
| `packages/backend/src/utils/public-visits.ts` | 방문 신호 페이지 이름 `team-pitch`(머문 시간 · 본 칸 n/8) |
| `packages/backend/src/utils/team-proxy.ts` | Team 대리 길 = 세 주소 금지(rules 0) |
| `packages/frontend/src/components/DashboardHeader.tsx` · `utils/team-pitch-menu.ts` | 헤더 메뉴(포커스 · 화면 돌아옴 · 60초 · 실패 때 다시 판정) |
| `packages/frontend/src/components/admin/TeamPitchAdmin.tsx` | 고객사 관리 「제안 메뉴 켜기 · 끄기」 · 감시 기록 맨 위 구역(외부 IP 허용 · 켠 업체 · 열람 · 막힘 · 시도 기록 · 머문 시간과 본 칸) |
| `packages/frontend/src/components/admin/tabs/CompaniesTab.tsx` · `WatchLogTab.tsx` · `constants/audit-action-labels.ts` | 단추 자리 · 구역 자리 · 감사 이름 |
| `docs/mockups/team-pitch/` | 페이지 원본(b.html · base.css · base.js · final.js · img · shots) · 묶기 = build.js(연락처 · 연락 창 단추가 다시 들어오면 묶기가 멈춤) |

## 4. 흐름

1. 헤더 = `GET /api/team-pitch/menu` → 판정 → 보임 / 안 보임.
2. 메뉴 누름 = `POST /api/team-pitch/open` → 판정 → 주소 `/api/team-pitch/view/<서명 값>`(1분) · 거절이면 막힌 시도 기록(사무실 밖 = 제한 계정 문자) + 403.
3. 새 창 = `GET /api/team-pitch/view/<주소>` → `takeTeamPitchTicket` = 다른 IP(문자 대상) · 이미 씀 · 시간 지남이면 막힌 시도 기록 + 404.
4. `openTeamPitchView` = 회선 주인 조회 → 판정 다시(받은 뒤 설정이 바뀌었을 수 있음) → 거절이면 막힌 시도 기록 → 페이지 읽기 → 열람 기록(실패 = 503) → 제한 계정이 사무실 밖이면 문자 → 보호 · 신호 주소를 끼워 내줌.
5. 페이지 안 시도 = `POST /api/team-pitch/view/<신호 신분>/signal/<종류>` → 204 · 연 사람 이름으로 기록 · 제한 계정이 10분에 3번 이상이면 문자. 같은 종류는 3초에 한 번만 보낸다.
6. 방문 신호 = public_page_visits `team-pitch`(머문 초 · 가장 멀리 본 칸).

## 5. 기록 종류(audit_logs)

| action | 언제 | details 주요 칸 | 문자 |
|---|---|---|---|
| `team_pitch_open` | 페이지를 내줌 | 업체 · 계정 · IP · 주인 · 기기 · 사무실 · 제한 · 외부 허용 · 시간 외 | 제한 계정이 사무실 밖 |
| `team_pitch_blocked` | 막힘 = `other_ip` 다른 IP 에서 주소 사용 · `reused` 이미 쓴 주소 · `expired` 시간 지남 · `outside` 사무실 밖 · `closed` 꺼진 업체 | 위 칸 + kind · issuedIp(받은 IP) · alerted | 제한 계정의 other_ip · outside |
| `team_pitch_signal` | 페이지 안 `contextmenu` · `save` · `print` · `source` · `copy` · `drag` · `devtools` · `capture` | 위 칸 + kind · issuedIp · alerted | 제한 계정 10분 3번 |
| `team_pitch_setting` | 업체 켜기 · 끄기 · 외부 허용 켜기 · 끄기 | kind · enabled / allow | 없음 |

감시 기록 표 「무엇」 칸 = 열람(초록) · 막힘(빨강) · 시도(노랑) · 문자를 보내는 경우 「문자 대상」 · 받은 IP 가 다르면 「받은 IP x」.

## 6. 운영

- **업체 켜기 · 끄기** = 슈퍼관리자 고객사 관리 → 「제안 메뉴 켜기 · 끄기」(감시 기록 권한 `isWatchLogViewer` · 기본 ceo).
- **외부 출장 때** = 감시 기록 맨 위 「외부 IP 허용 켜기」 → 돌아오면 「끄기」(자동으로 안 꺼짐).
- **페이지 고치기** = `docs/mockups/team-pitch/` 고침 → `node docs/mockups/team-pitch/build.js`(기본 출력 `scratch/team-pitch/team-pitch.html` · 바깥 요청 0) → PC 에서 `scp … administrator@58.227.193.62:pitch-pages/team-pitch.html` → 서버 `sha256sum` 이 로컬과 같은지 대조. 재시작 0.
- **전부 닫기** = 켠 업체를 모두 끔(메뉴 0 · 주소 발급 0). 파일을 지울 필요 없음.

## 7. 시험

| 파일 | 지키는 것 |
|---|---|
| `packages/backend/src/utils/__tests__/team-pitch-1216.test.ts`(26) | 판정 · 거절 사유 · 주소(다른 IP · 이미 씀 · 시간 지남 · 1,200장 · 3일 뒤 주인 · 재시작 뒤 시간 지남 · 열람 주소와 신호 신분 서로 못 씀 · 위조) · 보호(끼우는 자리 · 이스케이프 · 인쇄 · 종류 목록 일치) · 라우트(막힌 시도 기록 · 문자 · 회사 이름 실패 · 신호 주인 · 10분 3번 문자) |
| `packages/backend/src/utils/__tests__/team-pitch-1216.pg.test.ts` | 실 PG 기록 · 감시 기록 표 읽기(열람 · 막힘 · 시도) |
| `root-ledger.test.ts` | PLAIN_ERROR_OK `JWT_SECRET 미설정: Team 제안` · NULL_OK dedupKey |

## 8. 이력

- 1216 H1 = Codex 4R approve · 목업 두 안 → B안 · 페이지 한 파일 18.5MB.
- 1216 H2 = Codex 4R approve(1R 다섯 = 회사 이름 실패 · 신호 주인 · 주소 기억 상한 · 보호 늦음 · 「문자 대상」 → 주소를 서명 값으로 · 2R 둘 = 열지 못한 주소의 신호 · 재시작 뒤 쓴 주소 → 신호 신분 분리 · 프로세스 시작 값 · 3R = 신호 끝 시각 불수용 · 4R approve).
- 1216 밤 H3 = 연락 창(대표 전화 · 메일 · 이름) 뺌(Harold 「내 전화번호랑 이메일 나오는거 에바야」) · 「무료로 한 달 써 보기」 · 「상담 요청」 · 「이 조합으로 무료 한 달 시작」 단추 뺌 · 위 띠 · 첫 화면 = 「가격 보기」 · 「첫 한 달 무료」 글은 그대로 · final.css 지움 · 같이 고침 = 열람 신호 시작 검사(옛 「16진수 32자」 = H2 서명 주소에서 늘 거짓 → 머문 시간 · 본 칸 신호 0 · 시작 주소만 봄) · Codex 2R approve(1R approve + 범위 밖 한 줄 수용 · 2R approve · 둘 다 high · 하위 0) · 묶은 파일 sha256 d4f0dc6c… · 19,361,506 bytes · **23:31:03 서버 올림 = sha256 · 크기 일치(Harold 출력)** · 남은 = 화면 확인(가격 보기 · 연락처 0 · 머문 시간 한 줄).
- 남은 = C192-G1 화면 확인(시험 업체 켜기 → 그 계정 헤더 메뉴 → 새 창 → 감시 기록 열람 한 줄 · 우클릭 한 번 = 「시도 · 우클릭」 → 끄기).
