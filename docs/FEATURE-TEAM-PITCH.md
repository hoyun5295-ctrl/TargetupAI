# FEATURE-TEAM-PITCH — Team 한줄로 제안 페이지(C192)

| 시점 근거 | 내용 |
|---|---|
| 1216 C192-H1 · 21a39509 | 켠 업체 헤더 메뉴 · psy5868 사무실 IP 제한 · 열람 기록 |
| 1216 C192-G1 | 페이지 파일 서버에 올림(~/pitch-pages/team-pitch.html · sha256 7786f39c…e32e · 19,365,057 B) |
| 1216 C192-H2 · 45a1c63f | 감시 셋(막힌 시도 기록 · 문자 · 페이지 저장 · 인쇄 · 복사 막기 · 시도 기록 · 주소 = 서명 값) |
| 1225 C209 · 배포 끝 e56bfa9d | 「제안 감시」 메뉴(ceo) · 연 한 번 = 한 줄 · 본 곳과 누른 것까지(§9) |

배포 · 결과 = `status/DEPLOY-LEDGER.md` C192-H1 · G1 · H2 · C209-DDL-1 · H1 · 카드 = `status/STATUS-FEED.md` C192 · C209. 이 문서는 구조 · 불변 원칙 · 운영 방법을 소유한다.

## 1. 한 줄

슈퍼관리자가 켠 업체의 hanjul.ai 헤더에만 「Team 한줄로」 메뉴가 생기고, 누르면 새 창으로 Team 한줄로 제안 페이지(모션 · 우리 영상 다섯 · Team 화면 10장 · 한 파일)가 열린다. 제한 계정(psy5868)은 사무실 IP 에서만 메뉴가 보인다. 누가 · 어디서 · 얼마나 봤고 무엇을 눌렀는지, 막힌 시도, 페이지 안 저장 · 복사 시도를 남기고 「제안 감시」 메뉴에서 본다(§9).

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
| `packages/backend/src/utils/team-pitch.ts` | 설정 읽기 · 쓰기 · 판정 · 거절 사유 · 주소 발급 · 쓰기 · 읽기 · 신호 신분 · 페이지 보호 · 열람 · 막힘 · 시도 기록 · 문자 |
| `packages/backend/src/utils/pitch-recorder.ts` | ★C209 열람 기록 스크립트(두 제안 페이지 공용 · 서버가 내줄 때 끼움) · 한 일 상한 240(★C223 · 그 전 100) · 글자 40 · 옛 신호 스크립트 재우기 |
| `packages/backend/src/utils/pitch-watch.ts` | ★C209 읽기 한 곳(연 기록 + 본 기록 + 시도 · 여러 곳에서 열림 · 켜고 끈 이력) |
| `packages/backend/src/routes/team-pitch.ts` | 배선만 · view(GET 주소 · POST 신호) · menu · open · admin(settings · companies/:id · external · watch) |
| `packages/backend/src/app.ts` | view = helmet · 본문 파서 앞(278줄) · 사용자 문(513줄) · 관리자 문 = /api/admin 앞(576줄) |
| `packages/backend/src/utils/watch-alert.ts` | pitchDir · 사무실 IP · 회선 주인 · 기기 · 응답 정책(PITCH_RESPONSE_HEADERS) · 30분 간격 |
| `packages/backend/src/utils/public-visits.ts` | 방문 신호 페이지 이름 `team-pitch` · 신호 거름과 저장(머문 시간 · 본 칸 n/8 · 칸마다 머문 초 · 한 일) |
| `packages/backend/src/utils/team-proxy.ts` | Team 대리 길 = 세 주소 금지(rules 0) |
| `packages/frontend/src/components/DashboardHeader.tsx` · `utils/team-pitch-menu.ts` | 헤더 메뉴(포커스 · 화면 돌아옴 · 60초 · 실패 때 다시 판정) |
| `packages/frontend/src/components/admin/TeamPitchAdmin.tsx` | 고객사 관리 「제안 메뉴 켜기 · 끄기」 · 설정 읽기(`useTeamPitchSettings`) |
| `packages/frontend/src/components/admin/PitchWatchTab.tsx` | ★C209 「제안 감시」 화면(외부 IP 허용 · 켠 업체 · 켜고 끈 이력 · 열람 기록) · 맞춤 제안 상세이력 창도 같은 표(`PitchWatchList`) |
| `packages/frontend/src/components/admin/tabs/CompaniesTab.tsx` · `pages/AdminDashboard.tsx` · `constants/audit-action-labels.ts` | 단추 자리 · 메뉴 자리(보안 · 인증) · 감사 이름 |
| `docs/mockups/team-pitch/` | 페이지 원본(b.html · base.css · base.js · final.js · img · shots) · 묶기 = build.js(연락처 · 연락 창 단추가 다시 들어오면 묶기가 멈춤) |

## 4. 흐름

1. 헤더 = `GET /api/team-pitch/menu` → 판정 → 보임 / 안 보임.
2. 메뉴 누름 = `POST /api/team-pitch/open` → 판정 → 주소 `/api/team-pitch/view/<서명 값>`(1분) · 거절이면 막힌 시도 기록(사무실 밖 = 제한 계정 문자) + 403.
3. 새 창 = `GET /api/team-pitch/view/<주소>` → `takeTeamPitchTicket` = 다른 IP(문자 대상) · 이미 씀 · 시간 지남이면 막힌 시도 기록. 다른 IP = 404. 이미 씀 · 시간 지남(= 받은 IP 에서 새로고침 · 닫은 창 다시 열기 · `isTeamPitchReopen`) = 내용 없는 다시 여는 화면(`TEAM_PITCH_REOPEN_PAGE`) → 로그인한 브라우저면 2 와 같은 길로 새 주소를 받아 저절로 바꿔 연다(판정 · 열람 기록 · 문자 그대로 · 20초에 다섯 번까지) · 로그인 없음 · 거절 = 안내만(★C215 1228 금강제화 = 연 지 15분 뒤 다시 열다가 막힘).
4. `openTeamPitchView` = 회선 주인 조회 → 판정 다시(받은 뒤 설정이 바뀌었을 수 있음) → 거절이면 막힌 시도 기록 → 페이지 읽기 → 열람 기록(실패 = 503) → 제한 계정이 사무실 밖이면 문자 → 보호 · 신호 주소를 끼워 내줌.
5. 페이지 안 시도 = `POST /api/team-pitch/view/<신호 신분>/signal/<종류>` → 204 · 연 사람 이름으로 기록 · 제한 계정이 10분에 3번 이상이면 문자. 같은 종류는 3초에 한 번만 보낸다.
6. 방문 신호 = public_page_visits `team-pitch`(머문 초 · 가장 멀리 본 칸 · 칸마다 머문 초 · 한 일). 방문 번호 = 주소의 jti = 열람 · 시도 기록의 `details.visit`.

## 5. 기록 종류(audit_logs)

| action | 언제 | details 주요 칸 | 문자 |
|---|---|---|---|
| `team_pitch_open` | 페이지를 내줌 | 업체 · 계정 · IP · 주인 · 기기 · 사무실 · 제한 · 외부 허용 · 시간 외 | 제한 계정이 사무실 밖 |
| `team_pitch_blocked` | 막힘 = `other_ip` 다른 IP 에서 주소 사용 · `reused` 이미 쓴 주소 · `expired` 시간 지남 · `outside` 사무실 밖 · `closed` 꺼진 업체 | 위 칸 + kind · issuedIp(받은 IP) · alerted | 제한 계정의 other_ip · outside |
| `team_pitch_signal` | 페이지 안 `contextmenu` · `save` · `print` · `source` · `copy` · `drag` · `devtools` · `capture` | 위 칸 + kind · issuedIp · alerted | 제한 계정 10분 3번 |
| `team_pitch_setting` | 업체 켜기 · 끄기 · 외부 허용 켜기 · 끄기 | kind · enabled / allow | 없음 |

「제안 감시」 표 「무엇」 칸 = 열람(초록) · 막힘(빨강) · 시도(노랑 · 연 페이지에 붙는 시도는 그 줄의 「한 일」에 들어간다). 문자 대상 · 받은 IP 는 펼친 줄에 있다.

## 6. 운영

- **업체 켜기 · 끄기** = 슈퍼관리자 고객사 관리 → 「제안 메뉴 켜기 · 끄기」(★1229 C217 `isTeamPitchSwitcher` · ENV `TEAM_PITCH_SWITCH_IDS` · 기본 ceo · suran). 열람 기록 · 외부 IP 허용 = 감시 기록 권한 `isWatchLogViewer`(기본 ceo) 그대로이고, 켜고 끄기만 하는 계정의 화면에는 기록 이야기를 싣지 않는다.
- **외부 출장 때** = 보안 · 인증 → 「제안 감시」 맨 위 「외부 IP 허용 켜기」 → 돌아오면 「끄기」(자동으로 안 꺼짐).
- **페이지 고치기** = `docs/mockups/team-pitch/` 고침 → `node docs/mockups/team-pitch/build.js`(기본 출력 `scratch/team-pitch/team-pitch.html` · 바깥 요청 0) → PC 에서 `scp … administrator@58.227.193.62:pitch-pages/team-pitch.html` → 서버 `sha256sum` 이 로컬과 같은지 대조. 재시작 0.
- **전부 닫기** = 켠 업체를 모두 끔(메뉴 0 · 주소 발급 0). 파일을 지울 필요 없음.

## 7. 시험

| 파일 | 지키는 것 |
|---|---|
| `packages/backend/src/utils/__tests__/team-pitch-1216.test.ts`(26) | 판정 · 거절 사유 · 주소(다른 IP · 이미 씀 · 시간 지남 · 1,200장 · 3일 뒤 주인 · 재시작 뒤 시간 지남 · 열람 주소와 신호 신분 서로 못 씀 · 위조) · 보호(끼우는 자리 · 이스케이프 · 인쇄 · 종류 목록 일치) · 라우트(막힌 시도 기록 · 문자 · 회사 이름 실패 · 신호 주인 · 10분 3번 문자) |
| `packages/backend/src/utils/__tests__/team-pitch-1216.pg.test.ts` | 실 PG 기록 · 감시 기록 표 읽기(열람 · 막힘 · 시도) |
| `packages/backend/src/utils/__tests__/pitch-watch-1224.test.ts` · `pitch-watch-1224.pg.test.ts` | ★C209 끼우는 자리 · 옛 신호 재우기 · 스크립트 실행(가짜 시계) · 받는 꼴 · 잇기 · 여러 곳에서 열림 · 이력 · 원장 DDL 글자 그대로 |
| `root-ledger.test.ts` | PLAIN_ERROR_OK `JWT_SECRET 미설정: Team 제안` · NULL_OK dedupKey |

## 8. 이력

- 1216 H1 = Codex 4R approve · 목업 두 안 → B안 · 페이지 한 파일 18.5MB.
- 1216 H2 = Codex 4R approve(1R 다섯 = 회사 이름 실패 · 신호 주인 · 주소 기억 상한 · 보호 늦음 · 「문자 대상」 → 주소를 서명 값으로 · 2R 둘 = 열지 못한 주소의 신호 · 재시작 뒤 쓴 주소 → 신호 신분 분리 · 프로세스 시작 값 · 3R = 신호 끝 시각 불수용 · 4R approve).
- 1216 밤 H3 = 연락 창(대표 전화 · 메일 · 이름) 뺌(Harold 「내 전화번호랑 이메일 나오는거 에바야」) · 「무료로 한 달 써 보기」 · 「상담 요청」 · 「이 조합으로 무료 한 달 시작」 단추 뺌 · 위 띠 · 첫 화면 = 「가격 보기」 · 「첫 한 달 무료」 글은 그대로 · final.css 지움 · 같이 고침 = 열람 신호 시작 검사(옛 「16진수 32자」 = H2 서명 주소에서 늘 거짓 → 머문 시간 · 본 칸 신호 0 · 시작 주소만 봄) · Codex 2R approve(1R approve + 범위 밖 한 줄 수용 · 2R approve · 둘 다 high · 하위 0) · 묶은 파일 sha256 d4f0dc6c… · 19,361,506 bytes · **23:31:03 서버 올림 = sha256 · 크기 일치(Harold 출력)** · 남은 = 화면 확인(가격 보기 · 연락처 0 · 머문 시간 한 줄).
- 1231 가격표 바꿈(Harold 「이대로 확정」) = 기본 20 · 메시징 30 · 모바일 DM 40 · 이메일 30 · SNS 50 · 디자인 40 · 포스터 50 · 영상 70 · 바이럴 130 · 마케팅 기획 40 = 전부 500 · 패키지 할인 없음 · 기본만 따로 팔지 않음(「기본에 한 가지 이상」) · 가격의 자리 = `base.js` 의 `BASE_FEE` · `MODULES` 한 곳(전부 값 `ALL` 은 더해서 나옴) · 줄 목록 높이 제한 풂(열째 줄이 가려져 합계와 달라 보였음) · 첫 한 달 무료에서 바이럴만 뺌(Harold 「바이럴 빼고 준비」 · 「첫 한 달 0원」 칸 바로 아래 「바이럴은 첫 달부터 비용이 있습니다.」 · 까닭 = 체험단 · 블로그는 바깥 업체에 돈이 나감) · Codex 2R approve(1R 가격 · 2R 이 한 줄 · 둘 다 지적 0) · 묶은 파일 sha256 724a2646… · 19,361,504 bytes · **10:00:31 서버 올림 = sha256 · 크기 일치(Harold 출력 · C192-G2)** · 옛 묶음 사본 = `scratch/team-pitch/team-pitch-1216.html`.
- 남은 = C192-G1 화면 확인(시험 업체 켜기 → 그 계정 헤더 메뉴 → 새 창 → 감시 기록 열람 한 줄 · 우클릭 한 번 = 「시도 · 우클릭」 → 끄기).

## 9. 제안 감시(★1224 C209)

Harold 원문(1224) = 「맞춤제안만 있고 메뉴 자체가 없네 … 딴데로 빼돌리면 어떻게 알아」 · 「어떤 IP 에서 어디까지 뭘 봤고 뭘 눌렀는지」 · 「내 계정만 볼 수 있는 메뉴다」.

- **자리** = 슈퍼관리자 보안 · 인증 → 「제안 감시」. 문 = `isWatchLogViewer`(ENV `WATCH_VIEWER_IDS` · 코드 기본 ceo) = 메뉴 · `GET /api/admin/team-pitch/watch` · 맞춤 제안 상세이력 `GET /api/admin/pitch/pages/:page/visits` 셋이 같다.
- **대상** = Team 제안 페이지 + 맞춤 제안 주소. 연 것 한 번 = 한 줄(시각 · 무엇 · 페이지 · 누가 · IP · 어디까지 · 머문 시간 · 누른 것 · 회선 주인 · 기기). 줄을 펼치면 본 쪽 · 누른 단추 · 시도가 시간순, 옆에 쪽마다 머문 시간.
- **기록하는 길** = 서버가 페이지를 내줄 때 `<head>` 바로 뒤에 스크립트를 끼운다(`withPitchRecorder`). 페이지 파일은 안 바꾼다 → 이미 발급한 주소도 배포 뒤 방문부터 남는다. 파일 안의 옛 신호 스크립트는 시작 검사만 거짓으로 바꿔 재운다(한 번 연 것이 두 방문으로 남지 않게).
- **잇기** = 방문 번호 하나. 맞춤 = 내줄 때 만든 uuid · Team = 주소의 jti. 연 기록 `audit_logs.details.visit` = 본 기록 `public_page_visits.id`. 방문의 번호 · 페이지는 공개로 받는 값이라 페이지까지 같을 때만 잇는다(`linkPitchVisits`). 번호가 없는 배포 전 열람만 같은 페이지 · 같은 IP · 앞뒤 3분으로 잇는다.
- **한 일** = `public_page_visits.events`(jsonb · C209-DDL-1) `[{ a 연 뒤 초, k s 본 쪽 / c 누름 / t 시도, i 쪽(0부터), l 글자, d 머문 초 }]` · 240개까지(★C223 · 그 전 100). ★1230 C223 더한 종류 = `f` 페이지 안의 틀(DM · 메일 예시)을 본 % · `d` 틀 안에서 누름 · `v` 영상이 돌아간 초(f · v 는 틀 · 영상마다 한 줄 · 값만 커짐). 시도(t)는 맞춤 제안 주소에서 온 정한 종류(`PITCH_TRY_KINDS`)만 받는다 · Team 의 시도는 서명된 신호(`team_pitch_signal`)만 사실이고 이 칸으로 오면 버린다.
- **만나기 요청 · 들어온 링크**(★1230 C223) = 전용 제안 페이지의 단추(`pitch_reply`)는 같은 주소 · 같은 방문 번호의 열람 줄에 붙고, 붙을 줄이 없으면(어제 열어 둔 화면에서 오늘 누름) 따로 한 줄. `?p=one` 으로 연 방문 = 「윗분용 링크」.
- **여러 곳에서 열림** = 맞춤 제안 주소 하나를 화면으로 실제 본 서로 다른 IP 수. 사무실 · 슈퍼관리자 · 0초(미리보기 로봇)는 빼고, 통신사 휴대폰 공용 회선은 통신사마다 하나로 센다(표에 그리는 회선 주인과 같은 값으로 센다). 휴대폰이 기지국을 옮기며 IP 가 바뀐 것을 유출로 보지 않게 하려는 것이라, 같은 통신사 휴대폰 두 대는 한 곳으로 보인다.
- **못 보는 것** = 배포 전에 누른 것 · 화면 캡처 · 연 뒤 옆 사람에게 보여 준 것.
- **다시 열린 막힘** = 「이미 쓴 주소」 · 「시간 지난 주소」 바로 뒤 15초 안에 같은 계정 · 같은 IP 로 열렸으면 막힘 줄을 빼고 열람 한 줄로 보인다(열람 하나 = 바로 앞 막힘 하나 · 감사 기록에는 둘 다 남음 · ★C215). 다시 안 열린 막힘은 그대로 막힘 줄.
- **숨기지 않는 것** = 연 기록만 있고 본 기록이 없으면 「화면 기록 없음」(로봇 · 뜨기 전에 닫음) · 본 기록만 있으면 펼친 줄에 「연 기록 없이」로 적는다 · Team 의 시도를 붙일 본 기록이 없으면(방문 등록 실패 · 고른 기간 앞에 연 페이지) 시도만 따로 한 줄로 나온다.
