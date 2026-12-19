# C196 맞춤 제안 · 영상 쪽 예시 CF 고르기 설계서(2026-12-19)

## §0 접수 원문

- 1219 Harold 「와 비키니도 졸라 섹시하긴하다 대박이네 이건 일단 맞춤 제안으로 두고 공통제안에선 안보이게 하고 세라로 화장품 결온? CF 하나 만들어서 골라 선택할 수 있게 하자」
- 1219 Harold 「그 설계로 만들어 설계안 완벽하게 만들고 선택지를 주는거 있잖아?」

## §1 축 대조표(접수 항목마다 「이 축이 없으면 닫히는가」)

| 접수 항목 | 닫는 축 | 축이 없으면 |
|---|---|---|
| 비키니 = 맞춤 제안에서만 | 맞춤 제안 틀(의류)의 예시 영상 후보에 비키니 · 공개 폴더 밖 보관 | 안 닫힘 |
| 공통 제안에선 안 보이게 | C192 Team 한줄로 제안 페이지(`docs/mockups/team-pitch/build.js` VIDS 다섯) 변경 0 · 영상 스튜디오 예시(CF_RECIPES) 변경 0 | 안 닫힘 |
| 세라 결온 CF | 맞춤 제안 틀(화장품)의 예시 영상 후보에 세라 결온 | 안 닫힘 |
| 골라 선택 | 발급 화면에서 틀마다 후보 중 하나를 고름 · 초안에 저장 · 미리보기와 발급본이 같은 영상 | 안 닫힘 |

빠진 축 0.

## §2 지금(소스에서 뽑은 흐름)

| 이음매 | 소유 = 파일:함수 | 지금 값 |
|---|---|---|
| 틀 정의 | `utils/pitch-template.ts:PITCH_TEMPLATES` | 틀마다 `cf` = 레시피 id 하나 고정(beauty-kyeolon · fashion-soyo · food-ohudam · commerce-haru · clinic-thermage) |
| 영상 바이트 | `utils/pitch-template.ts:pitchVideo` | `recipeOf(t.cf)` → `frontend/public/hub/video/<file>` 을 data 주소로(캐시) |
| 영상 쪽 렌더 | `utils/pitch-template.ts:renderPitchHtml` 09 쪽 | `<video class="cf" src=data:…>` · 글 = 「가상 브랜드 {brand}, {kind}」 · 대사 글자 0 |
| 초안 | `utils/pitch-images.ts:createPitchDraft` · `PitchDraft` | `{ id, template, company, products }` · 영상 칸 없음 |
| 판 | `utils/pitch-images.ts:pitchDraftVersion` | 해시(틀 · 업체 · 제품명 · 칸 파일 · 쪽 종류 · `t.cf`) |
| 미리보기 · 발급 | `utils/pitch-images.ts:previewPitchDraft` · `publishPitchDraft` | `renderPitchHtml({ template, company, products, images })` · 발급 = 판 대조 뒤 렌더 |
| 틀 목록 API | `routes/admin-pitch.ts` `GET /templates` | key · label · productCount · slots(영상 정보 0) |
| 화면 | `frontend/src/pages/PitchPage.tsx` | 1 틀 · 업체 이름 → 2 스샷 → 3 칸 이미지 → 미리보기 → 주소 |
| 공개 | `routes/pitch-public.ts` · `utils/watch-alert.ts:PITCH_RESPONSE_HEADERS` | `media-src data:` · 파일 안의 영상만 |
| 공통 제안 | `docs/mockups/team-pitch/build.js` | VIDS 다섯 고정 · 이 설계가 건드리지 않음 |

## §3 설계

### 3-1 CT 하나 = `utils/pitch-cf.ts`(새 파일)

틀마다 예시 CF 후보 목록과 바이트 읽기를 이 파일 하나가 소유한다. `PitchTemplate.cf` 칸은 없앤다(진실 둘 금지).

```ts
export interface PitchCfChoice {
  id: string;            // 후보 id(초안 · 판 · API)
  label: string;         // 화면 카드 글(예: 결온 세럼 · Ms.한줄)
  model: string;         // 진행자 이름(화면 카드 · 페이지 글자 0)
  brand: string;         // 페이지 「가상 브랜드 {brand}, {kind}」
  kind: string;
  file: { dir: 'hub' | 'pitch'; name: string; sha256: string };
}
export const PITCH_CF_CHOICES: Record<PitchTemplateKey, readonly PitchCfChoice[]>;  // [0] = 기본
export function pitchCfChoices(t: PitchTemplateKey): readonly PitchCfChoice[];
export function pitchCfOf(t: PitchTemplateKey, id?: unknown): PitchCfChoice | null; // id 없음 = 기본 · 후보 밖 = null
export function pitchCfSrc(c: PitchCfChoice): string;                              // data:video/mp4 · 해시 다르면 던짐 · 캐시
export function pitchCfFile(t: PitchTemplateKey, id: unknown): string | null;      // 화면 미리 보기용 절대 경로(해시 맞을 때만)
```

- 기본 다섯 = 지금 레시피 예시 그대로. `brand` · `kind` · `file` 은 `recipeOf(...)` 의 `labels` · `sample` 에서 읽는다(복사 0). `dir: 'hub'` = `frontend/public/hub/video`.
- 새 후보 둘 = `dir: 'pitch'` = `backend/assets/pitch-cf/`(정적 공개 경로 없음 · 백엔드에 `express.static` 0 확인).

| 틀 | 후보(첫 줄 = 기본) |
|---|---|
| 화장품 | 결온 세럼 · Ms.한줄(beauty-kyeolon) / 결온 세럼 · 세라(`kyeolon-sera.mp4`) |
| 의류 | 울 니트 · Ms.한줄(fashion-soyo) / 블랙 비키니 · 세라(`bikini-sera.mp4` · 가상 브랜드 썸머라인) |
| 요식업 · 커머스 · 피부과 | 지금 하나 |

### 3-2 초안 · 판

- `PitchDraft.cf?: string` 추가. 없음 = 기본(7일 안 옛 초안도 그대로 기본으로 읽힘).
- `createPitchDraft` = `cf` 를 받지 않는다(기본으로 시작 · 고르기는 아래 한 길).
- `choosePitchCf(id, cf)` 새 함수 = `pitchCfOf(d.template, cf)` 가 null 이면 400 `PITCH_CF_UNKNOWN` · 아니면 `mutateDraft` 로 `d.cf = c.id`.
- `pitchDraftVersion` = `t.cf` 자리에 `[c.id, c.file.sha256]`(고른 영상이 바뀌면 판이 바뀜 → 그 전 미리보기로 발급 = 409).
- `previewPitchDraft` · `publishPitchDraft` = `renderPitchHtml({ …, cf: d.cf })`.

### 3-3 렌더

- `PitchRenderInput.cf?: string` 추가. `pitchCfOf(template, input.cf)` 가 null = 던짐(틀 밖 영상 = 렌더 거절).
- 09 쪽 = `pitchCfSrc(c)` · 글 = 「가상 브랜드 {c.brand}, {c.kind}」. 쪽 문장 · 단추 · 인쇄 규칙은 그대로. 모델 이름은 페이지에 쓰지 않는다(지금도 0).

### 3-4 API(`routes/admin-pitch.ts` · 배선만)

| 길 | 바뀜 |
|---|---|
| `GET /templates` | 틀마다 `cfChoices: [{ id, label, model }]` 더함 |
| `GET /drafts/:id` 등 초안 응답 | `draft.cf` 그대로 실림(없으면 화면이 기본으로 읽음) |
| `POST /drafts/:id/cf` 새 | `{ cf }` → `choosePitchCf` → `draftView` |
| `GET /templates/:key/cf/:id` 새 | 후보 영상 바이트(화면에서 보고 고르기 · `pitchCfFile` · 해시 맞을 때만 · 없으면 404) |

문은 지금 `router.use` 한 곳(슈퍼관리자 + AI 영업 허용 계정)이 그대로 덮는다.

### 3-5 화면(`PitchPage.tsx`)

- 2단계(스샷) 카드 위에 「영상 쪽 예시 CF」 칸 하나. 후보가 둘 이상인 틀에서만 보인다(하나면 칸 0 · 지금 화면 그대로).
- 후보 카드 = 세로 영상 작게(늘 소리 없이 돈다 · 조절 막대 0 · 소리는 미리보기 영상 쪽 단추로만 = Codex 구현 1R #1 후보 소리와 미리보기 소리 겹침) · 아래 `label` · 고른 카드 = 주황 테두리. 영상은 `outreachFetch` 로 받아 blob 주소(`DraftImage` 와 같은 길).
- 누르기 = `guard('영상 바꾸는 중', …)` 로 `POST /drafts/:id/cf` → `setView`. 미리보기를 열어 둔 뒤 바꾸면 판이 달라져 발급 = 409(지금 안내 그대로).

### 3-6 공통 제안 · 영상 스튜디오 변경 0 증명

- C192 `docs/mockups/team-pitch/build.js` · `base.js` VIDEOS = 이 설계 파일 목록에 없음.
- `utils/video-cf-recipes.ts` CF_RECIPES = 변경 0(시험 `recipeOf('bikini-yunseul')` = null 그대로).
- 새 영상 둘 = `frontend/public` 에 두지 않음 → hanjul.ai 주소로 받을 길 0.

### 3-7 세라 숨김(1219 Harold 「숨겨 (B안)」)

- 경위: Harold 「세라 너무 섹시한데 · 가슴이 너무 부각」 · 모델 창 사진 석 장(카드 · 상세 · 시트)이 깊게 파인 원피스 · 단정한 20대 여성 = 지안이 이미 표에 있음 · 세라 영상 자체는 스튜디오 규칙상 목선 닫힌 옷(A안 시안)으로 나옴.
- 소유 = `utils/video-cf-models.ts` 의 모델 칸 `hidden: true`(세라 한 줄) · 판정 함수 `pickableCfModel`(숨김 = null).
- 빠지는 곳 = 견적 form 모델 카드(`cfModelCards` → 한줄로 영상 스튜디오 · 숏츠 CF · Team 한빛 모델 표 · Team 사무실 모델 칸 모두 이 목록을 읽음) · 공개 그림 길(`cfModelImageOf` → Team 그림 길도 이 길을 거침) · 새 의뢰(`readCfBrief` = 「모델을 다시 골라 주세요」 · 화면 = 기존 `CF_MODEL_GONE` 안내).
- 그대로 = 이미 접수한 일 · 그 시안의 완성(부모 시안의 저장 의뢰를 `cfModelOf` 로 읽음 · `admitVideoJob` final = `readCfBrief` 0) · 맞춤 제안 세라 영상(미리 만든 mp4 · 모델 표를 읽지 않음).
- 다시 보이게 = 목선 닫힌 세라 사진 석 장을 받아 파일 · 해시를 바꾸고 `hidden` 한 줄을 지운다.

## §4 영향표(전 소비처)

| 소비처 | 지금 읽는 것 | 바뀐 뒤 | 동작 변화 |
|---|---|---|---|
| `pitch-template.ts:renderPitchHtml` | `t.cf` | `pitchCfOf(template, cf)` | cf 없음 = 지금과 같은 바이트(기본 = 같은 파일) |
| `pitch-template.ts:pitchVideo` | 레시피 파일 | 지움 → `pitchCfSrc` | 같은 캐시 · 해시 대조 더함 |
| `pitch-images.ts:pitchDraftVersion` | `t.cf` | `[c.id, sha256]` | 배포 전 미리보기 판 = 배포 뒤 409(1209 와 같은 꼴 · 다시 미리보기) |
| `pitch-images.ts:preview` · `publish` | 입력 넷 | + `cf` | cf 없음 = 기본 |
| `admin-pitch.ts` `/templates` | 틀 칸 | + `cfChoices` | 소비처 = `PitchPage.tsx` · 시험 `admin-pitch-route-1203`(grep `/api/admin/pitch`) · 칸을 더할 뿐 기존 칸 그대로 |
| `PitchPage.tsx` | 틀 목록 | 후보 칸 | 후보 하나인 틀 = 화면 그대로 |
| 공개 `/api/pitch/:token` | 발급 HTML 파일 | 그대로 | 이미 발급한 주소 = 파일 그대로(다시 렌더 0) |
| 시험 `pitch-template-1203` ①영상 쪽 · ②업체만 바뀜 | `PITCH_TEMPLATES[key].cf` | `pitchCfChoices(key)[0]` | 기대값 = 지금 해시 그대로 |
| 시험 `pitch-images-1203` 판 | `pitchDraftVersion` | cf 반영 | 판 = cf 바꾸면 다름 |
| 미가입 · 직접발송 회사 | 이 화면 문 0 | 그대로 | 0 |
| `video-cf-models.ts:cfModelCards` | 해시 맞는 17명 | 숨김 뺀 16명 | 세라 카드 0(한줄로 화면 · Team 모두) |
| `video-cf-models.ts:cfModelImageOf` | 표 id | 숨김 = null | `/api/video-cf/models/sera/*` = 404 · Team 그림 길 404 |
| `video-cf.ts:readCfBrief` | `findCfModel` | `pickableCfModel` | 새 의뢰 세라 = 「모델을 다시 골라 주세요」 · final 은 이 함수를 거치지 않음 |
| `video-cf-jobs.ts` · `video-cf.ts` 걸음 · 검사 | `cfModelOf(저장 의뢰)` | 그대로 | 이미 접수한 세라 일 = 세라 그대로 |
| Team `server/src/ct/video.ts` | `form.models` | 그대로(목록에서 세라가 빠짐) | 한빛 답 세라 = 표 밖 = 빈 값(기존 판정) · 코드 0 |

## §5 계약 시험(새 파일 `utils/__tests__/c196-pitch-cf-1219.test.ts`)

1. 후보 표: 틀마다 1개 이상 · 첫 줄 = 지금 레시피(id · 해시가 `recipeOf(...).sample` 과 같음) · id 틀 안에서 하나 · 파일이 있고 sha256 맞음.
2. 새 후보 둘 = `dir: 'pitch'` · 파일이 `backend/assets/pitch-cf/` 에 있고 `frontend/public` 어디에도 같은 해시 파일 없음.
3. `pitchCfOf`: id 없음 = 기본 · 다른 틀 id = null · 모르는 id = null.
4. 렌더: cf 없음 = 지금 기본 영상 해시 · cf = 세라 결온이면 그 해시 · 가상 브랜드 글 · 대사 글자 0 · 모델 이름 글자 0.
5. 렌더: 틀 밖 cf = 던짐.
6. 판: cf 만 바꾸면 판이 다르고 · 같은 cf 면 같음.
7. 발급: 미리보기 뒤 cf 를 바꾸면 409 · 다시 미리보기 판으로는 성공(실 파일 · 임시 폴더).
8. 공통 제안 변경 0: `docs/mockups/team-pitch/build.js` VIDS 에 새 후보 id · 파일 0 · CF_RECIPES 에 새 후보 0.
9. 기존 `pitch-template-1203` · `pitch-images-1203` 전부 초록(기대값 출처만 CT 로).

## §6 결정(Harold)

| # | 안건 | 후보 | 추천 |
|---|---|---|---|
| D1 | 새 두 편 화질 | 480p 시안 그대로 / 1080p | ★1219 실측 정정 = 지금 페이지의 기본 예시(결온 Ms.한줄 hub/video)도 480×854(화면 실측 videoWidth) → 새 두 편 480p 그대로 화질이 같다 · 1080p 는 다섯 기본 예시까지 같이 올릴 때 따로 |
| D2 | 세라 결온 | 지금 시안 완성(시드댄스 240크레딧 · 마지막 컷 어긋난 채) / 시안 한 번 더(45) 뒤 완성(240) | 한 번 더. 마지막 컷이 병을 보여 주는 장면이라 빠지면 제품 CF 끝맺음이 없습니다 |
| D3 | 비키니 | 해피완 1080p 새로(60 · 장면 달라짐) / 지금 480p | 해피완 1080p 새로 |

D1 ~ D3 결정 전에도 코드는 짓는다(파일만 갈아 끼움 · 해시는 CT 한 줄).

## §7 직원 확인(동작 · 볼 결과만)

1. 슈퍼관리자 「맞춤 제안 주소」 → 화장품 틀 · 업체 이름 → 시작하기.
   - 볼 결과: 스샷 칸 위에 「영상 쪽 예시 CF」 카드 둘(결온 세럼 · Ms.한줄 / 결온 세럼 · 세라). 첫 카드에 주황 테두리.
2. 세라 카드를 누름.
   - 볼 결과: 세라 카드로 테두리가 옮겨 감.
3. 스샷 6장 · 칸 이미지 → 미리보기 → 영상 쪽.
   - 볼 결과: 세라 결온 영상 · 「가상 브랜드 결온, 신상 세럼 소개」.
4. 요식업 틀로 새로 시작.
   - 볼 결과: 「영상 쪽 예시 CF」 칸이 보이지 않음.
5. Team 한줄로 제안 페이지(공통)를 염.
   - 볼 결과: 영상 다섯 그대로 · 비키니 0.

## §8-0 구현 결과(1219 밤)

- 구현 = 설계 §3 그대로 + 세라 숨김(§3-7) · Codex 구현 2R approve(1R #1 후보 영상 소리 + 미리보기 소리 겹침 → 후보 카드 조절 막대 삭제 · 늘 소리 없음 · 2R 지적 0 · gpt-6.3-astra · high · 하위 0 로그 대조).
- 시험 = backend tsc 0 · frontend tsc 0 · 단위 전체 933파일 15,506건(첫 실행 실패 2 = root-ledger R10 면제 목록 · admin-pitch-route-1203 잠금 함수 목록 → 새 코드에 맞춰 고친 뒤 통과).
- 화면 실측 = 모의 서버(틀 목록 = 실제 서버 코드로 뽑음) + 실제 프론트 · 화장품 틀 = 후보 둘 재생(muted · 조절 막대 0 · 480×854) · 세라 고르면 표시 이동.
- 원장 = C196-H1 · 미커밋.

## §8 배포

- DDL 0 · ENV 0 · 새 파일 = `utils/pitch-cf.ts` · `assets/pitch-cf/*.mp4` 둘 · 시험 하나.
- 백엔드 · 프론트 `build:safe` · 적재 0 확인 뒤 재시작 · 확인 = 서버 안에서 `node -e` 로 `pitchCfChoices('beauty').length = 2` · 영상 해시 맞음.
- Codex 구현 리뷰 = 닫힐 때까지(런북 §0-0).
