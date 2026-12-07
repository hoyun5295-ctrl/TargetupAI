/**
 * email-section-renderer.ts — DM Section[] → 이메일 안전 HTML (단일 진입점)
 *
 * DM 웹 렌더러(dm-section-renderer.ts)와 별개. 웹 렌더러는 CSS 변수·flex라 이메일에서 깨진다.
 * 본 렌더러는 <table> 인라인 스타일 + 절대 이미지 URL + CSS 변수/JS 0으로 이메일 클라이언트(아웃룩 포함) 호환.
 *
 * ★ 2026-07-13 이메일 디자인 3.0
 *   - 완전한 HTML 문서 출력(doctype+head) — 다크모드 meta(color-scheme)·모바일 @media·웹폰트 @import 자리.
 *     applyTracking 픽셀은 </body> 인지라 호환. 광고 footer는 EMAIL_FOOTER_SLOT 마커 치환(email-channel).
 *   - 불릿프루프 버튼(MSO VML roundrect) / 구도(treatment — EMAIL_TREATMENTS 단일 진실) /
 *     배경면 리듬(section.background) / 아트디렉션 모티프·디바이더 / 헤드라인 마커·밑줄 / 프리헤더 명시 우선.
 *   - design(ctx.design) 미설정 = 기존 디자인 2.0 산출과 동일 골격(회귀 0 — 테스트 고정).
 *
 * 원칙(LESSONS_BACKEND D152-4-4): template literal 안 raw 백틱 금지. 작성 후 tsc 검증.
 * verify 스크립트 DB-free 격리: escape를 로컬 정의(dm-section-renderer transitive import 회피).
 */
import type {
  Section, HeroProps, HeaderProps, TextCardProps, CtaProps, CtaButton, FooterProps,
  CouponProps, ProductCarouselProps, ProductCarouselItem, GalleryProps, GalleryImage,
  PromoCodeProps, StoreInfoProps, SnsProps, ReviewsProps,
  CountdownProps, VideoProps, YoutubeEmbedProps, InstagramEmbedProps, MapStoreLocatorProps, TplProps,
} from '../dm/dm-section-registry';
import { renderTplBlockEmail, tplEmailText } from '../dm/dm-template-blocks';   // ★ 1206 §26-5 A-3 · C-4
import type { DmBrandKit } from '../dm/dm-tokens';
import { resolveEmailBrand, readableEmailKit, emailSelfHostFontImport, type EmailBrand, type EmailDesign } from './email-tokens';
import { EMAIL_BLOCK_WHITELIST, EMAIL_INCOMPATIBLE, selectEmailTreatment } from './email-blocks';
import {
  EMAIL_PRODUCT_IMG_HEIGHT, EMAIL_PRODUCT_LIST_THUMB, EMAIL_PRODUCT_TITLE_SIZE_KEY,
  // ★ 2026-09-16 접수 8건 — 기대치를 원장이 소유한다(렌더러가 리터럴로 굳히면 계약이 두 곳이 된다)
  EMAIL_HEADER_BRAND_OFF_ALIGN, EMAIL_HERO_OVERLAY_BANDS, EMAIL_HERO_OVERLAY_TOP, EMAIL_SNS_CHIPS_PER_ROW,
} from './email-property-contract';
import { PRODUCT_GRID_ASPECT, PRODUCT_NAME_MAX_CHARS } from '../image-fit-spec';
// ★ 2026-07-02 스킴 없는 URL(www.x.y) https:// 정규화 + 쿠폰 마감 한국어 표시 (normalize CT)
import { normalizeWebUrl, formatKoreanDateTimeDisplay } from '../normalize';
// ★ 2026-09-04 CTA 배치 판정 CT — 편집기(공용 CtaEditor)·DM SSR과 **같은 하나**를 쓴다.
//   이메일 편집기가 DM의 SectionPropsEditor를 그대로 차용하므로, 여기서 다른 조건을 쓰면
//   편집기가 감춘 컨트롤을 소비하거나 그 반대가 된다(임은지 접수 후속 — DM만 고쳤던 자리).
import { ctaLayoutApplies } from '../dm/dm-art-direction';
import { signalLineOf, recoOrderedProducts } from '../product-signal-text';   // ★ 2026-11-14 C133 F2 ② 상품 반응 숫자 줄

export interface EmailRenderCtx {
  brandKit?: DmBrandKit | null;
  /** ★ 2026-07-13 캠페인 단위 디자인(테마·아트디렉션·서체·프리헤더) — 미설정 = 기존 렌더 */
  design?: EmailDesign | null;
  storeName?: string;
  publicBase?: string; // 절대 이미지 URL 접두(미설정 시 https://hanjul.ai)
  /** ★ 1206 §26-5 C-4 이벤트 알림 단추 주소 — 발송 엔진만 받는 분마다 넣음 · 없음(저장 · 미리보기 · 시험 발송) = 시험 링크 */
  dmLink?: (eventDmId: string, eventDmCode: string) => string;
}

/** 광고 footer 삽입 자리 — email-channel이 발송 시 치환(</body> 앞·수신거부 링크 법 준수 위치 보장). */
export const EMAIL_FOOTER_SLOT = '<!--EMAIL_FOOTER_SLOT-->';

/** HTML 이스케이프(로컬 — DB-free 격리). ★ 2026-09-15 아웃리치 웹 보기 자기 링크 대조(stripSelfLinkButtons)가 같은 규칙으로 href 를 맞춰야 해 export. */
export function esc(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 이메일 절대 이미지 URL — 상대경로면 publicBase 접두. */
function emailImg(src: string | undefined, publicBase?: string): string {
  if (!src) return '';
  if (/^https?:\/\//i.test(src)) return src;
  const base = (publicBase || 'https://hanjul.ai').replace(/\/$/, '');
  return base + '/' + String(src).replace(/^\//, '');
}

/**
 * ★ 2026-09-08(2) 비율 맞춤 이미지 URL — 우리 서버가 서빙하는 것에만 `?fit=…&mode=…`를 붙인다.
 *   서버(`utils/image-serve.ts`)가 그 비율의 캔버스로 이미지를 굽는다.
 *   `pad`(맞추기) = 원본을 통째로 넣고 남는 자리를 채운다. 무엇으로 채울지는 **사진을 보고 서버가 고른다**
 *     (단색 배경이면 그 색 · 복잡하면 블러 확장) — 렌더러가 색을 정해 보내면 야외컷에 색 덩어리가 붙는다.
 *   `crop`(채우기) = 꽉 채우고 넘치는 가장자리를 자른다(사용자가 고른 동작 그대로).
 *
 * ★ 왜 CSS로 안 되나 = 이 접수(2026-09-08 서수란)의 뷰어는 `height`도 `object-fit`도 무시한다.
 *   그러면 이미지가 원본 비율로 그려져 카드 높이가 제각각이 된다. 이미지 자체를 구워야 어느 뷰어에서든 같다.
 * ⛔ 외부 주소(원본 src가 이미 절대 URL)에는 붙이지 않는다 — 우리 서버를 거치지 않아 파라미터가 무의미하고,
 *   남의 URL에 우리 쿼리를 얹으면 그쪽 캐시·서명을 깨뜨릴 수 있다.
 */
function emailImgFitted(src: string | undefined, publicBase: string | undefined, mode: 'pad' | 'crop'): string {
  const url = emailImg(src, publicBase);
  if (!url) return '';
  if (/^https?:\/\//i.test(String(src))) return url;
  return `${url}${url.includes('?') ? '&' : '?'}fit=${PRODUCT_GRID_ASPECT}&mode=${mode}`;
}

/** 상품명 표시 상한 — 줄 수가 카드마다 다르면 이미지를 맞춰도 카드 높이가 어긋난다(접수 캡처: 4줄 vs 2줄).
 *  ⛔ CSS 말줄임에 기대지 않는다. 이 접수의 뷰어는 height·object-fit조차 무시한다. */
function clampProductName(name: string): string {
  // ⛔ 사용자가 넣은 줄바꿈은 지우지 않는다 — 상품명 개행 반영은 2026-07-22 직원 요청으로 들어간 기능이다.
  //   길이만 제한하고 `\n`은 그대로 넘겨 호출부가 <br>로 바꾼다.
  const s = String(name || '').trim();
  return s.length > PRODUCT_NAME_MAX_CHARS ? `${s.slice(0, PRODUCT_NAME_MAX_CHARS - 1)}…` : s;
}

/** ★ 2026-07-12 편집기 폰트 크기(headline_size/body_size 등) 소비 — DM 렌더러 fsDecl 미러.
 *  유효 숫자(10~64px clamp)면 인라인 px, 아니면 기본 토큰 크기(기존 산출 무변화 = 회귀 0). */
function fsPx(n: number | undefined, fallback: string): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return fallback;
  return `${Math.round(Math.min(Math.max(v, 10), 64))}px`;
}

/** ★ 2026-09-08 (남지현 접수 `cmtqtw3m00a07jnotpv8cfrcu` "CTA 버튼 가이드 라인 표시")
 *  둥근 모서리 셀을 담는 표에 **반드시 함께 실어야 하는** 스타일.
 *
 *  이 문서는 전역으로 `table{border-collapse:collapse}`를 건다(아웃룩 셀 간격 방지). 그런데
 *  collapse 표에서는 셀의 `border-radius`가 **테두리에 적용되지 않는다** — 배경만 둥글게 남고
 *  테두리는 직각으로 그려져, 둥근 버튼·카드 바깥에 사각 선이 하나 더 보인다(접수 원문 = "가이드 라인").
 *  구도·색과 무관하게 재현되며, 접수는 CTA 하나였지만 상품 카드·리뷰·매장 정보·쿠폰·framed 텍스트도 같았다.
 *
 *  ⛔ 전역 규칙을 separate로 돌리는 처방은 택하지 않는다 — 이 문서 밖의 표(청구서·정산 메일)까지 바뀐다.
 *  ⛔ `border-spacing:0`을 빼면 separate 표의 기본 셀 간격(2px)이 살아나 여백이 어긋난다. 항상 한 쌍이다.
 *  계약 고정 = `__tests__/email-round-cell-contract.test.ts`(border+radius 셀을 전수로 훑어 부모 표를 검사). */
const ROUND_CELL_TABLE = 'border-collapse:separate;border-spacing:0';

// ────────────── ★ 2026-07-13 디자인 3.0 헬퍼 ──────────────

/** 헤드라인 강조 — 마커펜(그라데이션 워시)/밑줄. DM emphasizeHead의 인라인 스타일판(클래스 불가). */
function emphasizeHead(headEscaped: string, emphasis: string | undefined, b: EmailBrand): string {
  if (emphasis === 'marker') return `<span style="background:linear-gradient(transparent 58%,${b.markerWash} 58%)">${headEscaped}</span>`;
  if (emphasis === 'underline') return `<span style="border-bottom:3px solid ${b.primary}">${headEscaped}</span>`;
  return headEscaped;
}

/** 아트디렉션 모티프 — 헤드라인 위 포인트(rule/dot/index). bracket은 bracketWrap이 담당. */
function motifHtml(b: EmailBrand, ordinal: number): string {
  if (b.motif === 'rule') return `<div style="margin-bottom:${b.sp[3]};font-size:0;line-height:0"><span style="display:inline-block;width:28px;height:3px;background:${b.primary}"></span></div>`;
  if (b.motif === 'dot') return `<div style="margin-bottom:${b.sp[3]};font-size:0;line-height:0"><span style="display:inline-block;width:7px;height:7px;border-radius:999px;background:${b.primary}"></span></div>`;
  if (b.motif === 'index') return `<div style="font-size:12px;font-weight:800;letter-spacing:0.18em;color:${b.primary};margin-bottom:${b.sp[2]}">${String(Math.max(1, ordinal)).padStart(2, '0')}</div>`;
  return '';
}

/** bracket 모티프 — 헤드라인 블록을 왼쪽 룰 프레임으로 감쌈. */
function bracketWrap(inner: string, b: EmailBrand): string {
  if (b.motif !== 'bracket') return inner;
  return `<div style="border-left:3px solid ${b.primary};padding-left:${b.sp[4]}">${inner}</div>`;
}

/** 섹션 사이 디바이더 행 (hairline/gap/rule — DM sectionDivider의 테이블판). */
function dividerRow(b: EmailBrand): string {
  if (b.divider === 'hairline') return `<tr><td style="padding:0 ${b.sp[6]}"><hr style="border:none;border-top:1px solid ${b.border};margin:0"></td></tr>`;
  if (b.divider === 'gap') return `<tr><td style="height:${b.sp[5]};font-size:0;line-height:0">&nbsp;</td></tr>`;
  if (b.divider === 'rule') return `<tr><td align="center" style="padding:${b.sp[3]} 0"><hr style="border:none;border-top:3px solid ${b.primary};width:36px;margin:0 auto"></td></tr>`;
  return '';
}

/** 배경면 리듬(section.background) — 블록 행들을 배경 밴드 td로 감쌈. dark는 renderBlock이 브랜드 재해석. */
function wrapBand(rowsHtml: string, bgStyle: string): string {
  return `<tr><td style="padding:0;${bgStyle}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table></td></tr>`;
}

// ────────────── 블록 렌더러 ──────────────

// 이메일용 히어로 높이(전체화면 vh는 이메일 불가 → 큰 고정 px). td height 속성 + style로 클라이언트 호환.
// ★ 2026-08-28 남지현 접수 cmtck9xxo0447jnotnjo3n8ff — 이 값들은 처음부터 정확히 실려 나가고 있었는데
//   아래 셸의 모바일 분기가 `.em-hero{height:auto !important}`로 전부 덮어 높이 선택이 죽어 있었다.
//   미리보기 패널은 폭 360px라 그 분기가 항상 걸렸고, 실제 발송에서도 모바일 메일앱에서 무시됐다.
//   td의 height는 최소 높이처럼 동작해 내용이 넘치면 셀이 늘어난다 = auto로 눌러 둘 이유가 없었다.
//   계약 = email-editor-parity.test.ts "셸 CSS가 히어로 높이를 덮지 않는다".
const HERO_HEIGHT_PX: Record<string, number> = { sm: 200, md: 320, lg: 480, full: 600 };

function renderHero(p: HeroProps, b: EmailBrand, ctx: EmailRenderCtx, treatment: string, ordinal: number, bOnDark: EmailBrand = b): string {
  const img = emailImg(p.image_url, ctx.publicBase);
  const align = p.align || 'center';
  const minH = HERO_HEIGHT_PX[(p.height as string) || 'md'] || 320;
  const headEsc = esc(p.headline).replace(/\n/g, '<br>');
  // ★ 2026-08-27 이미지 초점·맞춤 소비(임은지 접수 cmtb65jft02y5jnot96pjwvjo).
  //   focus는 편집기에 있는데 배경 위치가 'center center'로 굳어 있었고, split 구도는 높이·맞춤·초점을
  //   셋 다 안 읽어 이미지가 원본 비율로 늘어났다. 기본값은 옛 문자열과 같아 다른 캠페인은 무변화.
  const focusPos = p.focus === 'top' || p.focus === 'bottom' ? p.focus : 'center';
  const heroImgFit = p.image_fit === 'contain'
    ? `object-fit:contain;background:${b.bg}`
    : `object-fit:cover;object-position:center ${focusPos}`;

  // ★ 3.0 구도 typographic — 이미지 미사용 대형 타이포(에디토리얼). 모티프+디스플레이 서체.
  if (treatment === 'typographic') {
    const inner = bracketWrap(
      motifHtml(b, ordinal)
      + `<div style="font-family:${b.displayFont};font-size:${fsPx(p.headline_size, b.type.hero.size)};line-height:1.12;font-weight:${b.type.hero.weight};letter-spacing:${b.type.hero.letterSpacing};color:${esc(p.headline_color || b.text)};margin:0">${emphasizeHead(headEsc, p.headline_emphasis as string | undefined, b)}</div>`
      + (p.sub_copy ? `<div style="font-size:${fsPx(p.sub_copy_size, b.type.body.size)};line-height:${b.type.body.lineHeight};color:${esc(p.sub_copy_color || b.textMuted)};margin-top:${b.sp[4]}">${esc(p.sub_copy).replace(/\n/g, '<br>')}</div>` : ''),
      b,
    );
    return `<tr><td class="em-hero" style="padding:${b.sp[12]} ${b.sp[6]};text-align:${align}">${inner}</td></tr>`;
  }

  // ★ 3.0 구도 split — 이미지 절반 + 텍스트 절반(모바일 = em-stack 세로 스택). 이미지 없으면 classic 폴백.
  if (treatment === 'split' && img) {
    // 높이 고정 박스 — 없으면 세로로 긴 원본(이미지 스튜디오 산출물 등)이 그대로 늘어나 옆 칸 텍스트가 밀린다.
    const imgCell = `<td width="50%" valign="middle" class="em-stack" style="padding:0"><img src="${esc(img)}" alt="${esc(p.headline || '')}" height="${minH}" style="width:100%;height:${minH}px;${heroImgFit};display:block;border:0"></td>`;
    const txtCell = `<td width="50%" valign="middle" class="em-stack" style="padding:${b.sp[6]};text-align:${align}">`
      + motifHtml(b, ordinal)
      + `<div style="font-family:${b.displayFont};font-size:${fsPx(p.headline_size, b.type.h1.size)};line-height:1.2;font-weight:${b.type.hero.weight};letter-spacing:${b.type.hero.letterSpacing};color:${esc(p.headline_color || b.text)};margin:0">${emphasizeHead(headEsc, p.headline_emphasis as string | undefined, b)}</div>`
      + (p.sub_copy ? `<div style="font-size:${fsPx(p.sub_copy_size, b.type.body.size)};line-height:${b.type.body.lineHeight};color:${esc(p.sub_copy_color || b.textMuted)};margin-top:${b.sp[3]}">${esc(p.sub_copy).replace(/\n/g, '<br>')}</div>` : '')
      + '</td>';
    return `<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${imgCell}${txtCell}</tr></table></td></tr>`;
  }

  if (img) {
    // ★ 2026-09-04 남지현 접수 `cmtl5wq5v0800jnotk46ozykf` — 기본 구도에서만 사진이 통째로 사라졌다.
    //   원인 = 이 자리가 사진을 CSS `background-image`로 내보내고 있었던 것. CSS 배경을 지우는 수신
    //   클라이언트에서는 폴백색(어두운 본문색)만 남아 검정 면이 된다. 같은 메일의 분할 구도(`<img>`)는
    //   정상이었으니 URL·이미지 차단이 아니라 **태그가 갈랐다**(접수 원문이 그대로 판별식이었다).
    //   ⛔ 이메일에서 사진은 배경이 아니라 `<img>`로 내보낸다. MSO VML 폴백은 아웃룩 데스크탑만 덮으므로
    //     웹메일이 CSS 배경을 지우는 경우를 못 막는다. 계약 = email-property-contract.EMAIL_PHOTO_AS_IMG_TAG.
    //   조판 = 사진 한 장 + 그 아래 텍스트 밴드(분할 구도의 이미지 셀 배관을 세로로 재사용).
    //   오버레이 토글은 "밴드를 어둡게"로 이어받는다 — 색을 지정하지 않은 기존 캠페인의 흰 글씨가
    //   옛 스크림 위와 같은 대비로 그대로 읽힌다(밴드를 끄면 본문색으로 내려간다).
    // ★ 2026-09-16 (남지현 접수 cmu3n4c4b03xfjnlumbg75qcz) 오버레이 프리셋을 무엇으로 바꿔도 변화가 없었다 —
    //   이 함수가 `p.overlay`를 한 번도 읽지 않았다(DM은 heroOverlayCss로 소비 · dm-section-renderer 91행).
    //   이메일은 위 계약대로 사진이 `<img>`라 **사진 위에 그라디언트를 겹칠 수 없다**. 그래서 프리셋의 뜻을
    //   사진에 붙는 텍스트 밴드로 옮긴다 — 강도는 밴드 농도로, `상단 방향`은 밴드를 사진 위로.
    //   값·매핑은 원장(EMAIL_HERO_OVERLAY_BANDS)이 소유한다.
    // ⛔ 미지정(빈 값)은 손대지 않는다 = 옛 overlay_gradient 토글 그대로(기존 캠페인 출력 무변화).
    const preset = typeof p.overlay === 'string' ? EMAIL_HERO_OVERLAY_BANDS[p.overlay] : undefined;
    const banded = preset ? preset.onDark : p.overlay_gradient !== false;
    // 다크 밴드는 리터럴 고정(#171717 — DM 다크 패널 원칙). 다크 테마에서도 어두운 면을 유지한다.
    //   브랜드 틴트만 런타임 주색을 쓴다(원장에 리터럴로 굳히면 회사마다 다른 색을 못 낸다).
    const presetBg = preset ? (preset.bg || (p.overlay === 'brand' ? b.primary : b.cardBg)) : '';
    const bandBg = presetBg || (banded ? '#171717' : b.cardBg);
    // 밴드를 사진 위로 올리는 프리셋(상단 방향) — 조판 순서만 뒤집는다.
    const bandOnTop = p.overlay === EMAIL_HERO_OVERLAY_TOP;
    // ★ 2026-07-02 줄바꿈(\n→<br>) + 색상 직접 지정(미지정 = 밴드 유무별 기본색) + ★ 2026-07-12 크기 직접 지정(fsPx)
    const headColor = esc(p.headline_color || (banded ? '#ffffff' : b.text));
    const subColor = esc(p.sub_copy_color || (banded ? 'rgba(255,255,255,0.92)' : b.textMuted));
    // 강조색 = 밴드가 어두우면(banded) 보정 전 킷(bOnDark) · 흰 면이면 보정 킷(b). 호출부 renderBlock 주석 참조.
    const headline = `<div style="font-family:${b.displayFont};font-size:${fsPx(p.headline_size, b.type.hero.size)};line-height:${b.type.hero.lineHeight};font-weight:${b.type.hero.weight};letter-spacing:${b.type.hero.letterSpacing};color:${headColor};margin:0">${emphasizeHead(headEsc, p.headline_emphasis as string | undefined, banded ? bOnDark : b)}</div>`;
    const sub = p.sub_copy
      ? `<div style="font-size:${fsPx(p.sub_copy_size, b.type.body.size)};line-height:${b.type.body.lineHeight};color:${subColor};margin-top:${b.sp[3]}">${esc(p.sub_copy).replace(/\n/g, '<br>')}</div>`
      : '';
    const imgRow = `<tr><td style="padding:0"><img src="${esc(img)}" alt="${esc(p.headline || '')}" width="600" height="${minH}" style="width:100%;max-width:600px;height:${minH}px;${heroImgFit};display:block;border:0"></td></tr>`;
    // ⛔ 문구가 없으면 밴드 자체를 안 그린다 — 문구가 들어간 완성 포스터를 통짜로 올리는 사용법(편집기
    //   "이미지 맞춤" 안내가 권하는 그 방식)에서 사진 아래 빈 검정 띠만 남는 것을 막는다.
    //   밴드 면은 `bgcolor` 속성도 함께 싣는다 — 아웃룩 Word 엔진은 인라인 background를 흘릴 수 있고,
    //   그때 흰 면 위에 흰 글씨가 남는다(글자색은 밴드가 있다는 전제로 정해지기 때문이다).
    const textRow = (headEsc || p.sub_copy)
      ? `<tr><td class="em-hero" bgcolor="${bandBg}" style="background:${bandBg};padding:${b.sp[8]} ${b.sp[6]};text-align:${align}">${headline}${sub}</td></tr>`
      : '';
    const rows = bandOnTop ? `${textRow}${imgRow}` : `${imgRow}${textRow}`;
    return `<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr>`;
  }

  // 이미지 없음 — 높이만 적용(텍스트 세로 가운데). 단색/투명 배경. ★ 2026-07-02 줄바꿈+색상 지정 동일 적용 + 크기(fsPx)
  const headlineD = `<div style="font-family:${b.displayFont};font-size:${fsPx(p.headline_size, b.type.hero.size)};line-height:${b.type.hero.lineHeight};font-weight:${b.type.hero.weight};letter-spacing:${b.type.hero.letterSpacing};color:${esc(p.headline_color || b.text)};margin:0">${emphasizeHead(headEsc, p.headline_emphasis as string | undefined, b)}</div>`;
  const subD = p.sub_copy
    ? `<div style="font-size:${fsPx(p.sub_copy_size, b.type.body.size)};line-height:${b.type.body.lineHeight};color:${esc(p.sub_copy_color || b.textMuted)};margin-top:${b.sp[3]}">${esc(p.sub_copy).replace(/\n/g, '<br>')}</div>`
    : '';
  return `<tr><td height="${minH}" valign="middle" class="em-hero" style="height:${minH}px;padding:${b.sp[8]} ${b.sp[6]};text-align:${align}">${motifHtml(b, ordinal)}${headlineD}${subD}</td></tr>`;
}

/** ★ 2026-09-16 D-Day 문구 — DM 헤더(dm-section-renderer 138행)와 **같은 규칙**. 지난 날짜는 `D+n`.
 *  ⛔ 이메일에는 JS가 없어 **렌더 시점** 기준 정적 계산이다(수신함에서 숫자가 줄지 않는다).
 *    카운트다운 블록(renderCountdownStatic)과 같은 한계이고, 계약 = EMAIL_HEADER_VARIANTS 주석. */
function headerDdayText(eventDate: string | undefined): string {
  if (!eventDate) return '';
  const end = new Date(eventDate).getTime();
  if (!Number.isFinite(end)) return '';
  const days = Math.ceil((end - Date.now()) / 86400000);
  return days > 0 ? 'D-' + days : days === 0 ? 'D-Day' : 'D+' + Math.abs(days);
}

function renderHeader(p: HeaderProps, b: EmailBrand, ctx: EmailRenderCtx): string {
  const brand = esc(p.brand_name || ctx.storeName || '');
  const align = p.align || 'center';
  // ★ 2026-08-31 (임은지 접수 cmtgt4pgm0543jnot7j7j02xu) 브랜드명 색이 테마 본문색으로 **고정**돼 있어
  //   편집기의 "브랜드명 색"이 이메일에서만 죽어 있었다(DM 렌더러는 같은 값을 읽는다 · dm-section-renderer 127행).
  //   편집 패널을 DM과 공유하는 구조라, 이메일 렌더러가 안 읽으면 칸은 보이는데 조용히 무시된다.
  // ⛔ 미지정이면 옛 값(b.text) 그대로 — 기존 캠페인 출력이 한 글자도 바뀌지 않는다(회귀 0).
  const brandColor = p.title_color ? esc(p.title_color) : b.text;

  // banner = 전폭 이미지
  if (p.variant === 'banner' && p.banner_image_url) {
    const img = emailImg(p.banner_image_url, ctx.publicBase);
    return `<tr><td style="padding:0"><img src="${esc(img)}" alt="${brand}" width="600" style="width:100%;max-width:600px;display:block;border:0"></td></tr>`;
  }

  // ★ 2026-09-16 (남지현 접수 cmu3m03ze03najnlu1fjw857n) 형태를 D-Day·쿠폰으로 바꿔도 아무 변화가 없었다 —
  //   이 함수가 `banner` 하나만 분기하고 나머지를 전부 로고형으로 떨어뜨려, 입력한 이벤트 제목·종료일·
  //   할인 라벨·쿠폰 코드가 어디에도 안 실렸다(화면에는 브랜드명만 남았다 = 접수 원문 그대로).
  //   DM 렌더러(dm-section-renderer 136~158행)는 네 형태를 모두 그리고 있었다 — 이메일만 빠져 있었다.
  // ⛔ 그라데이션 면은 solid 폴백을 함께 싣는다(아웃룩은 background-image를 무시한다).
  //   사진이 아니라 색 장식이므로 EMAIL_PHOTO_AS_IMG_TAG 금지 대상이 아니다(그 계약의 금지 대상은 url(...)뿐).
  const brandLine = brand
    ? `<div style="font-size:${b.type.tiny.size};color:#ffffff;opacity:0.72;margin-top:${b.sp[2]}">${brand}</div>`
    : '';
  if (p.variant === 'countdown') {
    const dday = headerDdayText(p.event_date);
    const ddayTag = dday ? `<div style="font-family:${b.displayFont};font-size:${b.type.hero.size};font-weight:900;letter-spacing:2px;color:#ffffff">${esc(dday)}</div>` : '';
    const title = p.event_title ? `<div style="font-size:${b.type.small.size};color:#ffffff;opacity:0.92;margin-top:${b.sp[2]};font-weight:500">${esc(p.event_title)}</div>` : '';
    return `<tr><td style="padding:${b.sp[6]} ${b.sp[6]};background:${b.primary};background-image:${b.heroGrad};text-align:center">${ddayTag}${title}${brandLine}</td></tr>`;
  }
  if (p.variant === 'coupon') {
    const label = p.discount_label ? `<div style="font-family:${b.displayFont};font-size:${b.type.h3.size};font-weight:700;color:#ffffff;margin-bottom:${b.sp[2]}">${esc(p.discount_label)}</div>` : '';
    // 코드 알약 = 흰 워시 위 모노 대문자(쿠폰 블록 스터브와 같은 톤). 표 셀이라 아웃룩도 면이 나온다.
    const code = p.coupon_code
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;${ROUND_CELL_TABLE}"><tr><td bgcolor="#ffffff" style="padding:${b.sp[2]} ${b.sp[6]};background:rgba(255,255,255,0.92);border-radius:${b.radius.md};font-family:${b.mono};font-size:${b.type.h2.size};font-weight:900;letter-spacing:3px;color:${b.primary}">${esc(p.coupon_code)}</td></tr></table>`
      : '';
    return `<tr><td style="padding:${b.sp[6]} ${b.sp[6]};background:${b.accent};background-image:linear-gradient(135deg,${b.accent} 0%,${b.primary} 100%);text-align:center">${label}${code}${brandLine}</td></tr>`;
  }

  // logo(기본) = 로고 + 브랜드명 + 대표 전화
  // ★ 2026-09-16 (남지현 접수 cmu3mkzba03wmjnlufa4o1n68) "브랜드명 표시"를 미사용으로 눌러도 그대로였다 —
  //   `show_brand_name`을 이 함수가 한 번도 읽지 않았다(DM은 읽는다 · dm-section-renderer 128행).
  //   끈 뒤 모습은 편집기 안내문이 약속한 대로 **로고만 중앙**이다(EMAIL_HEADER_BRAND_OFF_ALIGN).
  // ⛔ 미지정/true = 옛 출력 그대로(회귀 0).
  const showBrand = p.show_brand_name !== false;
  const logoAlign = showBrand ? align : EMAIL_HEADER_BRAND_OFF_ALIGN;
  const logo = p.logo_url ? emailImg(p.logo_url, ctx.publicBase) : '';
  const logoH = p.logo_size === 'sm' ? '24' : p.logo_size === 'lg' ? '48' : '32';
  const brandFs = p.brand_size === 'sm' ? b.type.small.size : p.brand_size === 'lg' ? b.type.h1.size : b.type.h3.size;
  const logoTag = logo ? `<img src="${esc(logo)}" alt="${brand}" height="${logoH}" style="height:${logoH}px;display:inline-block;vertical-align:middle;border:0">` : '';
  const brandTag = (showBrand && brand) ? `<span style="font-family:${b.displayFont};font-size:${brandFs};font-weight:700;color:${brandColor};vertical-align:middle;margin-left:${logo ? b.sp[2] : '0'}">${brand}</span>` : '';
  // ★ 2026-09-16 대표 전화 — 편집기 안내가 "탭하면 전화 연결"인데 이메일에는 한 줄도 안 나가고 있었다(DM은 tel 링크).
  const phoneTag = p.phone
    ? `<div style="margin-top:${b.sp[1]}"><a href="tel:${esc(String(p.phone).replace(/[^0-9+\-]/g, ''))}" style="font-size:${b.type.tiny.size};color:${b.textMuted};text-decoration:none">${esc(p.phone)}</a></div>`
    : '';
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]};text-align:${logoAlign};border-bottom:1px solid ${b.border}">${logoTag}${brandTag}${phoneTag}</td></tr>`;
}

function renderTextCard(p: TextCardProps, b: EmailBrand, ctx: EmailRenderCtx, treatment: string, ordinal: number): string {
  const align = p.align || 'left';
  const img = p.image_url ? emailImg(p.image_url, ctx.publicBase) : '';
  // ★ 2026-09-08 (남지현 접수 `cmtqsp5uw09yujnot3k93uh62`) HTML `width` 속성 = 인라인 style을 못 읽는 뷰어의 유일한 폭 계약.
  //   실측 원인: 이 태그에 속성이 하나도 없어, 1792×2400 원본이 그대로 펴지며 문서 폭을 1792px로 벌렸다
  //   (탑텐 캠페인 쿠폰 이미지 `334c6f5e…` · 하이웍스 수신에서 좌우 스크롤). CSS가 살아 있으면 style이 이겨 출력 무변화.
  const imgTag = img ? `<img src="${esc(img)}" alt="${esc(p.headline || '')}" width="552" style="width:100%;max-width:552px;display:block;border:0;border-radius:${b.radius.md}">` : '';
  // ★ 2026-07-07(5) 디자인 2.0 — 태그 = 자간 넓은 오버라인 (쿠폰 COUPON 인장과 동일 언어)
  const tag = p.tag ? `<div style="font-size:${b.type.tiny.size};font-weight:800;letter-spacing:0.18em;color:${b.primary};margin-bottom:${b.sp[2]}">${esc(p.tag)}</div>` : '';
  const headEsc = p.headline ? esc(p.headline).replace(/\n/g, '<br>') : '';
  // ★ 3.0 구도 — lead(큰 리드문)/framed(프레임)/quote(인용). classic = 기존 산출.
  const headFs = treatment === 'lead' ? fsPx(p.headline_size, b.type.h1.size) : fsPx(p.headline_size, b.type.h2.size);
  const bodyFs = (treatment === 'lead' || treatment === 'quote') ? fsPx(p.body_size, b.type.h3.size) : fsPx(p.body_size, b.type.body.size);
  const bodyLh = (treatment === 'lead' || treatment === 'quote') ? '1.7' : b.type.body.lineHeight;
  // ★ 2026-07-02 헤드라인 줄바꿈 + 색상 직접 지정 (미지정 = 기존 기본색) + ★ 2026-07-12 크기 직접 지정(fsPx)
  const head = headEsc ? `<div style="font-family:${b.displayFont};font-size:${headFs};line-height:${b.type.h2.lineHeight};font-weight:${b.type.h2.weight};color:${esc(p.headline_color || b.text)};margin:0 0 ${b.sp[3]} 0">${emphasizeHead(headEsc, p.headline_emphasis as string | undefined, b)}</div>` : '';
  const quoteMark = treatment === 'quote' ? `<div style="font-family:Georgia,serif;font-size:44px;line-height:1;color:${b.primary};margin-bottom:${b.sp[2]}">&ldquo;</div>` : '';
  const bodyHtml = p.body ? `<div style="font-size:${bodyFs};line-height:${bodyLh};color:${esc(p.body_color || b.text)}">${esc(p.body).replace(/\n/g, '<br>')}</div>` : '';
  const textHtml = `<div style="text-align:${align}">${motifHtml(b, ordinal)}${tag}${quoteMark}${bracketWrap(head + bodyHtml, b)}</div>`;
  const pos = p.image_position || 'top';
  let inner: string;
  if (img && (pos === 'left' || pos === 'right')) {
    const imgCell = `<td width="220" valign="top" class="em-stack" style="padding-right:${b.sp[4]}">${imgTag}</td>`;
    const txtCell = `<td valign="top" class="em-stack">${textHtml}</td>`;
    inner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${pos === 'left' ? imgCell + txtCell : txtCell + imgCell}</tr></table>`;
  } else if (img && pos === 'bottom') {
    inner = `${textHtml}<div style="padding-top:${b.sp[4]}">${imgTag}</div>`;
  } else if (img) {
    inner = `<div style="padding-bottom:${b.sp[4]}">${imgTag}</div>${textHtml}`;
  } else {
    inner = textHtml;
  }
  if (treatment === 'framed') {
    inner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${ROUND_CELL_TABLE}"><tr><td style="border:2px solid ${b.border};border-radius:${b.radius.md};padding:${b.sp[6]}">${inner}</td></tr></table>`;
  }
  const pad = treatment === 'lead' ? `${b.sp[8]} ${b.sp[6]}` : b.sp[6];
  return `<tr><td style="padding:${pad}">${inner}</td></tr>`;
}

// 이메일 호환 버튼 — 이미지 버튼 금지, table 셀 배경 + padding (아웃룩 호환).
// ★ 2026-07-07(5) 이메일 디자인 2.0 — primary=그라데이션(미지원 클라이언트 solid 폴백)+그림자, 대형 터치 타깃.
// ★ 2026-07-13 디자인 3.0 — MSO VML roundrect 동봉(아웃룩 데스크탑 불릿프루프) + invert(bar 구도 흰 버튼).
function renderButton(btn: CtaButton, b: EmailBrand, invert = false): string {
  const normalized = normalizeWebUrl(btn.url || '');
  const url = /^https?:\/\//i.test(normalized) ? normalized : '#';
  let bg = b.primary, bgImage = b.btnGrad, color = '#ffffff', border = b.primary, shadow = `0 2px 5px rgba(15,23,42,0.12),0 10px 24px ${b.primaryDashed}`;
  let vmlFill = b.primary, vmlStroke = '';
  if (btn.style === 'secondary') { bg = b.accent; bgImage = 'none'; border = b.accent; shadow = '0 2px 8px rgba(15,23,42,0.12)'; vmlFill = b.accent; }
  else if (btn.style === 'outline') { bg = b.cardBg; bgImage = 'none'; color = b.primary; shadow = 'none'; vmlFill = b.cardBg; vmlStroke = b.primary; }
  if (invert) { bg = '#ffffff'; bgImage = 'none'; color = b.primary; border = '#ffffff'; shadow = 'none'; vmlFill = '#ffffff'; vmlStroke = ''; }
  // ★ 2026-08-31 (임은지 접수 cmtgtxqdj054jjnot99virpq9) 편집기의 버튼별 "버튼색"이 이메일에서만 죽어 있었다 —
  //   이 함수가 btn.color를 한 번도 읽지 않아 스타일 3종 어디서도 지정색이 나가지 않았다(접수 원문).
  //   규칙은 DM `ctaBtnColorStyle`(dm-section-renderer 440행)과 **같은 한 벌**이다 — 다르게 두면 편집 미리보기와
  //   실제 메일이 갈린다. outline = 테두리·글씨색만, 그 외 = 배경색 + 흰 글씨.
  // ⛔ 지정색은 구도 반전(bar의 흰 버튼)보다 뒤에 적용한다. 사람이 고른 색이 자동 반전보다 우선이다.
  // ⛔ VML(아웃룩 데스크탑)도 같이 바꾼다 — 빠뜨리면 아웃룩에서만 옛 색이 나가 "일부 수신자만 색이 다르다"가 된다.
  const customColor = typeof btn.color === 'string' && btn.color.trim() ? esc(btn.color.trim()) : '';
  if (customColor) {
    if (btn.style === 'outline') {
      border = customColor; color = customColor; vmlStroke = customColor;
    } else {
      bg = customColor; bgImage = 'none'; border = customColor; color = '#ffffff';
      vmlFill = customColor; vmlStroke = '';
    }
  }
  // ★ 2026-10-08 버튼 글씨 색(임은지 접수 cmuz1aijm0) — DM ctaBtnColorStyle 과 같은 규칙: 버튼 색 뒤에 덮는다(VML 글씨도 같이)
  const customText = typeof btn.text_color === 'string' && btn.text_color.trim() ? esc(btn.text_color.trim()) : '';
  if (customText) color = customText;
  const vml = `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${esc(url)}" style="height:46px;v-text-anchor:middle;width:230px" arcsize="30%" fillcolor="${vmlFill}" ${vmlStroke ? `strokecolor="${vmlStroke}"` : 'stroke="f"'}><w:anchorlock/><center style="color:${color};font-family:sans-serif;font-size:15px;font-weight:800">${esc(btn.label)}</center></v:roundrect><![endif]-->`;
  const htmlBtn = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;${ROUND_CELL_TABLE}"><tr><td style="border-radius:14px;background:${bg};background-image:${bgImage};border:1px solid ${border};box-shadow:${shadow}"><a href="${esc(url)}" style="display:inline-block;padding:14px 34px;font-size:${b.type.body.size};font-weight:800;letter-spacing:-0.01em;color:${color};text-decoration:none">${esc(btn.label)}</a></td></tr></table>`;
  return `${vml}<!--[if !mso]><!-->${htmlBtn}<!--<![endif]-->`;
}

function renderCta(p: CtaProps, b: EmailBrand, treatment: string): string {
  let buttons = (p.buttons || []).filter((x) => x && x.label);
  if (buttons.length === 0) return '';
  // ★ 3.0 구도 ghost — 전 버튼 아웃라인
  if (treatment === 'ghost') buttons = buttons.map((x) => ({ ...x, style: 'outline' as CtaButton['style'] }));
  // ★ 3.0 구도 bar — 전폭 강조 밴드 + 반전(흰) 버튼
  if (treatment === 'bar') {
    const btns = buttons.map((btn) => `<tr><td align="center" style="padding:${b.sp[2]} 0">${renderButton(btn, b, true)}</td></tr>`).join('');
    return `<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:${b.primary};background-image:${b.btnGrad};padding:${b.sp[6]}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${btns}</table></td></tr></table></td></tr>`;
  }
  // ★ 2026-09-04 버튼 배치(가로/세로) — 판정은 CT가 소유하고 여기서는 사용자 선택과 합치기만 한다.
  //   가로는 한 행에 <td>를 나란히 둔다(Outlook 호환 = 테이블 셀. flex·inline-block은 못 쓴다).
  //   세로는 종전 마크업 그대로라 기존 메일 출력이 바이트 단위로 같다.
  if ((p.layout || 'stack') === 'row' && ctaLayoutApplies(treatment, buttons.length)) {
    const cells = buttons
      .map((btn) => `<td align="center" style="padding:${b.sp[2]} 4px">${renderButton(btn, b)}</td>`)
      .join('');
    return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]}"><table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto"><tr>${cells}</tr></table></td></tr>`;
  }
  const btns = buttons.map((btn) => `<tr><td align="center" style="padding:${b.sp[2]} 0">${renderButton(btn, b)}</td></tr>`).join('');
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${btns}</table></td></tr>`;
}

function renderFooter(p: FooterProps, b: EmailBrand): string {
  const parts: string[] = [];
  if (p.notes) parts.push(esc(p.notes).replace(/\n/g, '<br>'));
  const cs: string[] = [];
  if (p.cs_phone) cs.push('고객센터 ' + esc(p.cs_phone));
  // ★ 2026-07-16 상담시간 줄바꿈(엔터) 반영 — notes·legal_text와 동일하게 \n→<br>. DM 수정 이메일 미러.
  if (p.cs_hours) cs.push(esc(p.cs_hours).replace(/\n/g, '<br>'));
  if (cs.length) parts.push(cs.join(' · '));
  if (p.legal_text) parts.push(esc(p.legal_text).replace(/\n/g, '<br>'));
  // 수신거부 링크는 발송 시 시스템 자동 부착 — 여기서 렌더 X.
  // ★ 2026-07-07(5) 디자인 2.0 — 여유 행간·여백 (본문과 호흡 분리)
  const body = parts.map((t) => `<div style="margin:${b.sp[2]} 0">${t}</div>`).join('');
  return `<tr><td style="padding:${b.sp[8]} ${b.sp[6]};border-top:1px solid ${b.border};text-align:center;font-size:${b.type.tiny.size};line-height:1.7;color:${b.textMuted}">${body}</td></tr>`;
}

function formatWon(n: number | undefined): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return v.toLocaleString('ko-KR') + '원';
}

// ★ 2026-07-07(5) 이메일 디자인 2.0 — 쿠폰 = 티켓 2톤 골격 (인앱 쿠폰 티켓 톤 미러).
//   본권(강조색 워시 + 대형 혜택 타이포) / 절취 점선 / 스터브(흰 면 + 코드). 코드 없으면 본권 단독.
// ★ 2026-07-13 3.0 구도 spotlight — 다크 패널(리터럴 #171717 — DM 다크 패널 원칙) 위 대형 혜택.
function renderCoupon(p: CouponProps, b: EmailBrand, treatment: string): string {
  const label = esc(p.discount_label || '');
  if (!label && !p.coupon_code) return '';
  const cond: string[] = [];
  if (p.min_purchase) cond.push(formatWon(p.min_purchase) + ' 이상');
  // ★ 2026-07-02 ISO 원문("2026-07-30T03:00:00.000Z") 노출 → KST 한국어 표시
  if (p.expire_date) cond.push(esc(formatKoreanDateTimeDisplay(p.expire_date)) + '까지');
  if (p.usage_condition) cond.push(esc(p.usage_condition));

  // ★ 2026-09-02 편집기 속성 소비(남지현 접수 cmtjhsd8a06y9jnotvcc8pqo6) — 연결 URL과 색 4개가
  //   편집기에는 있는데 이 함수가 한 번도 안 읽던 것. 접수 원문 = "URL을 삽입해도 클릭 되는 부분이 없다".
  //   DM SSR(dm-section-renderer 303·322·339행)과 편집 캔버스(CouponSection.tsx)는 5개 전부 소비 중이라
  //   **이메일만** 죽어 있었다(공용 편집기 = CouponEditor.tsx 하나를 두 채널이 쓴다).
  //   ⛔ 미지정이면 전부 옛 값이라 기존 캠페인 출력은 한 글자도 안 바뀐다(무회귀).
  //   ⛔ 구도 2종 모두에 넣는다 — 한쪽만 소비하면 "구도를 바꾸면 색이 사라진다"가 된다.
  //   근거표 = email-property-contract.ts EMAIL_COUPON_PROPS · 검증 = __tests__/email-editor-parity.test.ts
  //   버튼은 renderButton CT를 그대로 쓴다(URL 정규화·https 가드·아웃룩 VML이 이미 그 안에 있다).
  //   라벨은 DM과 같은 "쿠폰 사용하기" 고정 — 다르게 두면 편집 미리보기와 실제 메일이 갈린다.
  //   버튼 색은 편집기 안내대로 공통 '버튼 색'(accent_color)이 담당한다(button_color = 쿠폰코드 알약 배경).
  const ctaUrl = normalizeWebUrl(p.cta_url || '');
  const ctaHtml = /^https?:\/\//i.test(ctaUrl)
    ? `<div style="margin-top:${b.sp[5]}">${renderButton({ label: '쿠폰 사용하기', url: ctaUrl, style: 'primary' }, b)}</div>`
    : '';

  if (treatment === 'spotlight') {
    const cardBgS = p.card_bg_color ? esc(p.card_bg_color) : '#171717';
    const labelColorS = p.label_color ? esc(p.label_color) : '#ffffff';
    const codeBgS = p.button_color ? esc(p.button_color) : 'rgba(255,255,255,0.06)';
    const codeTextS = p.code_text_color ? esc(p.code_text_color) : b.accent;
    const condLineS = cond.length ? `<div style="font-size:${b.type.tiny.size};color:rgba(255,255,255,0.66);margin-top:${b.sp[3]}">${cond.join(' · ')}</div>` : '';
    const overlineS = `<div style="font-size:${b.type.tiny.size};font-weight:800;letter-spacing:0.18em;color:${b.accent};margin-bottom:${b.sp[2]}">COUPON</div>`;
    const labelS = label ? `<div style="font-family:${b.displayFont};font-size:34px;line-height:1.2;font-weight:800;letter-spacing:-0.02em;color:${labelColorS}">${label}</div>` : '';
    const codeS = p.coupon_code
      ? `<div style="margin-top:${b.sp[4]}"><span style="display:inline-block;padding:${b.sp[3]} ${b.sp[6]};background:${codeBgS};border:1px dashed ${b.accent};border-radius:${b.radius.sm};font-family:${b.mono};font-size:${b.type.h3.size};font-weight:800;letter-spacing:3px;color:${codeTextS}">${esc(p.coupon_code)}</span></div>`
      : '';
    return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:${b.sp[8]} ${b.sp[6]};background:${cardBgS};border-radius:${b.radius.lg};text-align:center">${overlineS}${labelS}${condLineS}${codeS}${ctaHtml}</td></tr></table></td></tr>`;
  }

  const cardBg = p.card_bg_color ? esc(p.card_bg_color) : '';
  const mainBg = cardBg || b.primarySoft;
  const stubBg = cardBg || b.cardBg;
  const labelColor = p.label_color ? esc(p.label_color) : b.primary;
  const codeBg = p.button_color ? esc(p.button_color) : b.primarySoft;
  const codeText = p.code_text_color ? esc(p.code_text_color) : b.primary;
  const condLine = cond.length ? `<div style="font-size:${b.type.tiny.size};color:${b.textMuted};margin-top:${b.sp[3]}">${cond.join(' · ')}</div>` : '';
  const overline = `<div style="font-size:${b.type.tiny.size};font-weight:800;letter-spacing:0.18em;color:${b.primary};margin-bottom:${b.sp[2]}">COUPON</div>`;
  const labelTag = label ? `<div style="font-family:${b.displayFont};font-size:30px;line-height:1.25;font-weight:800;letter-spacing:-0.02em;color:${labelColor}">${label}</div>` : '';
  const topRadius = p.coupon_code ? `${b.radius.lg} ${b.radius.lg} 0 0` : b.radius.lg;
  const mainRow = `<tr><td style="padding:${b.sp[8]} ${b.sp[6]} ${b.sp[6]};background:${mainBg};border:2px dashed ${b.primaryDashed};border-bottom:${p.coupon_code ? 'none' : `2px dashed ${b.primaryDashed}`};border-radius:${topRadius};text-align:center">${overline}${labelTag}${condLine}</td></tr>`;
  const stubRow = p.coupon_code
    ? `<tr><td style="padding:${b.sp[5]} ${b.sp[6]};background:${stubBg};border:2px dashed ${b.primaryDashed};border-top:2px dashed ${b.primaryDashed};border-radius:0 0 ${b.radius.lg} ${b.radius.lg};text-align:center"><div style="display:inline-block;padding:${b.sp[3]} ${b.sp[6]};background:${codeBg};border:1px dashed ${b.primary};border-radius:${b.radius.sm};font-family:${b.mono};font-size:${b.type.h3.size};font-weight:800;letter-spacing:3px;color:${codeText}">${esc(p.coupon_code)}</div></td></tr>`
    : '';
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${ROUND_CELL_TABLE}">${mainRow}${stubRow}</table>`;
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]}">${card}${ctaHtml}</td></tr>`;
}

function renderProductCarousel(p: ProductCarouselProps, b: EmailBrand, ctx: EmailRenderCtx, treatment: string): string {
  // ★ 2026-11-14 C133 F2 ① 받는 분마다 관심 상품을 앞에 — 켜져 있고(p.reco_order) 발송 길이 그 받는 사람에게 앞세울 자리를 실었으면 그 상품부터 그린다(없으면 저장 순서).
  //   순서를 먼저 정하고 이름 없는 항목 거르기 · 6개 자르기를 한다(앞세운 상품이 잘리지 않게).
  const items = recoOrderedProducts({ reco_order: p.reco_order, reco_front: p.reco_front, products: p.products }).filter((x) => x && x.name).slice(0, 6);
  if (items.length === 0) return '';

  // ★ 2026-08-26 편집기 속성 소비(임은지 접수 cmt9gn8of01vujnotzl63acsl) — 배경색·글씨공간 색·
  //   이미지 맞춤·정렬·높이가 편집기에만 있고 이메일 렌더러가 한 번도 안 읽던 것. DM 렌더러 미러.
  //   ⛔ 미지정이면 전부 옛 값이라 기존 캠페인 출력은 한 글자도 안 바뀐다(무회귀).
  //   근거표 = email-property-contract.ts · 검증 = __tests__/email-editor-parity.test.ts
  const sectionBg = p.background_color ? `;background:${esc(p.background_color)}` : '';
  const cardBg = p.caption_bg_color ? esc(p.caption_bg_color) : b.cardBg;
  const hKey: 'sm' | 'md' | 'lg' = p.image_height === 'sm' || p.image_height === 'lg' ? p.image_height : 'md';
  const imgH = EMAIL_PRODUCT_IMG_HEIGHT[hKey];
  const thumbH = EMAIL_PRODUCT_LIST_THUMB[hKey];
  // 맞추기(contain)는 여백이 생기므로 그 여백을 배경색으로 채운다(미지정이면 테마 배경).
  // 채우기(cover)에서 정렬이 가운데면 아무것도 덧붙이지 않는다 — 옛 출력과 문자 단위로 같게.
  const isContain = p.image_fit === 'contain';
  const containBg = p.background_color ? esc(p.background_color) : b.bg;
  const imgFitCss = isContain
    ? `object-fit:contain;background:${containBg}`
    : `object-fit:cover${p.image_focus === 'top' || p.image_focus === 'bottom' ? `;object-position:center ${p.image_focus}` : ''}`;

  // 제목 크기·색 — md = h3 = 현행이라 미지정이면 옛 출력 그대로.
  const titleSizeKey = EMAIL_PRODUCT_TITLE_SIZE_KEY[p.title_size === 'sm' || p.title_size === 'lg' ? p.title_size : 'md'];
  const titleColor = p.title_color ? esc(p.title_color) : b.text;
  const title = p.title ? `<div style="font-family:${b.displayFont};font-size:${b.type[titleSizeKey].size};font-weight:700;color:${titleColor};padding:0 0 ${b.sp[4]};text-align:center">${esc(p.title)}</div>` : '';

  const priceOf = (it: ProductCarouselItem, big = false): string => {
    const fs = big ? b.type.h3.size : b.type.body.size;
    // ★ 2026-09-09 v4 가격이 없는 상품(렌더 DOM 카드 · SPA 몰)은 가격 줄 0 — 옛 출력은 "0원"·"NaN원"(DM 렌더러와 짝)
    const hasPrice = Number.isFinite(Number(it.price)) && Number(it.price) > 0;
    const hasDiscount = it.discount_price != null && Number.isFinite(Number(it.discount_price)) && Number(it.discount_price) > 0;
    if (!hasPrice && !hasDiscount) return '';
    return hasDiscount
      ? `<span style="font-size:${fs};color:${b.primary};font-weight:800">${formatWon(it.discount_price)}</span>${hasPrice ? ` <span style="color:${b.textMuted};text-decoration:line-through;font-size:${b.type.small.size}">${formatWon(it.price)}</span>` : ''}`
      : `<span style="font-size:${fs};color:${b.text};font-weight:800">${formatWon(it.price)}</span>`;
  };
  // ★ 2026-11-14 C133 F2 ② — 상품 반응 숫자 줄 · 그릴지 = signalLineOf 한 곳(DM 렌더러와 같은 함수) · 아니면 빈 글(옛 출력 그대로)
  const signalOf = (it: ProductCarouselItem): string => {
    const text = signalLineOf({ show_signal: p.show_signal }, it);
    return text ? `<div style="margin-top:${b.sp[1]};font-size:${b.type.small.size};color:${b.textMuted}">${esc(text)}</div>` : '';
  };
  const linkOf = (it: ProductCarouselItem): string => {
    const normalizedLink = normalizeWebUrl(it.link_url || '');
    return /^https?:\/\//i.test(normalizedLink) ? normalizedLink : '';
  };

  // ★ 2026-07-07(5) 디자인 2.0 — 상품 = 보더 카드(면+테두리+라운드), 가격 강조색 800
  // ★ 2026-07-14 카드 등고(Harold 신고) — 이미지 박스 고정 200px cover + 무이미지 placeholder +
  //   상품명 2줄 확보(min-height 37px) → 옆 카드와 가격 줄·하단 정렬(DM SSR 고정 박스 방식 미러).
  //   object-fit 미지원 구형 클라이언트는 이미지가 늘어질 뿐 칸 정렬은 유지된다.
  const cellFor = (it: ProductCarouselItem): string => {
    // ★ 2026-09-08(2)(3) 카드 높이가 제각각이던 것 — 이미지를 서버가 같은 비율로 구워 준다.
    //   맞추기는 원본 통째로(잘림 0 · 0905 지적 유지) · 채우기는 잘라서 꽉(사용자가 고른 동작 그대로).
    //   ⛔ 두 갈래 모두 구워야 한다 — 서수란 접수의 캠페인들이 채우기였고, 그 뷰어는 height·object-fit을
    //     둘 다 무시해 이미지가 원본 비율로 그려졌다(맞추기만 구우면 그 캠페인은 그대로 깨진다).
    const img = emailImgFitted(it.image_url, ctx.publicBase, isContain ? 'pad' : 'crop');
    const url = linkOf(it);
    const imgTag = img
      // alt도 같은 길이로 자른다 — 이미지 차단 환경에서는 alt가 그 자리에 표시되므로 여기가 길면 또 어긋난다.
      ? `<img src="${esc(img)}" alt="${esc(clampProductName(it.name))}" width="100%" height="${imgH}" style="width:100%;height:${imgH}px;${imgFitCss};display:block;border:0;border-radius:${b.radius.sm}">`
      : `<div style="width:100%;height:${imgH}px;background:${b.bg};border-radius:${b.radius.sm};font-size:0;line-height:0">&nbsp;</div>`;
    // 상품명은 2줄 분량으로 잘라 카드 높이를 맞춘다(줄 수가 다르면 이미지를 맞춰도 어긋난다).
    const meta = `<div style="font-size:${b.type.small.size};color:${b.text};font-weight:600;margin-top:${b.sp[2]};line-height:1.4;min-height:37px">${esc(clampProductName(it.name)).replace(/\n/g, '<br>')}</div><div style="margin-top:${b.sp[1]}">${priceOf(it)}</div>${signalOf(it)}`;
    const inner = url ? `<a href="${esc(url)}" style="text-decoration:none;color:inherit">${imgTag}${meta}</a>` : `${imgTag}${meta}`;
    const cardTable = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${ROUND_CELL_TABLE}"><tr><td style="padding:${b.sp[3]};background:${cardBg};border:1px solid ${b.border};border-radius:14px">${inner}</td></tr></table>`;
    return `<td width="50%" valign="top" class="em-stack" style="padding:${b.sp[2]}">${cardTable}</td>`;
  };

  // ★ 3.0 구도 list — 1열 가로 행(썸네일 96px + 메타)
  if (treatment === 'list') {
    const rowFor = (it: ProductCarouselItem): string => {
      const img = emailImg(it.image_url, ctx.publicBase);
      const url = linkOf(it);
      const imgTag = img ? `<img src="${esc(img)}" alt="${esc(it.name)}" width="${thumbH}" style="width:${thumbH}px;height:${thumbH}px;${imgFitCss};display:block;border:0;border-radius:${b.radius.sm}">` : '';
      const meta = `<div style="font-size:${b.type.body.size};color:${b.text};font-weight:700;line-height:1.4">${esc(it.name).replace(/\n/g, '<br>')}</div><div style="margin-top:${b.sp[1]}">${priceOf(it)}</div>${signalOf(it)}`;
      const rowInner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${imgTag ? `<td width="${thumbH}" valign="top" style="padding-right:${b.sp[4]}">${imgTag}</td>` : ''}<td valign="middle">${url ? `<a href="${esc(url)}" style="text-decoration:none;color:inherit">${meta}</a>` : meta}</td></tr></table>`;
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:${b.sp[2]};${ROUND_CELL_TABLE}"><tr><td style="padding:${b.sp[3]} ${b.sp[4]};background:${cardBg};border:1px solid ${b.border};border-radius:14px">${rowInner}</td></tr></table>`;
    };
    return `<tr><td style="padding:${b.sp[6]}${sectionBg}">${title}${items.map(rowFor).join('')}</td></tr>`;
  }

  // ★ 3.0 구도 focus — 대표 1개 전폭 카드 + 나머지 2열
  let focusHtml = '';
  let gridItems = items;
  if (treatment === 'focus') {
    const it = items[0];
    gridItems = items.slice(1);
    const img = emailImg(it.image_url, ctx.publicBase);
    const url = linkOf(it);
    // 대표 이미지는 원래 자연 높이(고정 박스 없음)라 object-fit이 걸리지 않는다.
    // 맞춤·정렬·높이 중 하나라도 지정됐을 때만 고정 박스를 주고, 아니면 옛 출력 그대로 둔다(무회귀).
    const focusTouched = p.image_fit === 'contain' || p.image_focus === 'top' || p.image_focus === 'bottom'
      || p.image_height === 'sm' || p.image_height === 'lg';
    const bigH = p.image_height === 'sm' ? 220 : p.image_height === 'lg' ? 360 : 280;
    const bigStyle = focusTouched
      ? `width:100%;height:${bigH}px;${imgFitCss};display:block;border:0;border-radius:${b.radius.sm}`
      : `width:100%;display:block;border:0;border-radius:${b.radius.sm}`;
    // width 속성 = style을 못 읽는 뷰어의 폭 계약(위 552 주석과 같은 축). 격자 구도(439행)와 같은 방식.
    const imgTag = img ? `<img src="${esc(img)}" alt="${esc(it.name)}" width="100%" style="${bigStyle}">` : '';
    const meta = `<div style="font-family:${b.displayFont};font-size:${b.type.h3.size};color:${b.text};font-weight:700;margin-top:${b.sp[3]};line-height:1.4">${esc(it.name).replace(/\n/g, '<br>')}</div><div style="margin-top:${b.sp[1]}">${priceOf(it, true)}</div>${signalOf(it)}`;
    const inner = url ? `<a href="${esc(url)}" style="text-decoration:none;color:inherit">${imgTag}${meta}</a>` : `${imgTag}${meta}`;
    focusHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:${b.sp[2]};${ROUND_CELL_TABLE}"><tr><td style="padding:${b.sp[4]};background:${cardBg};border:1px solid ${b.border};border-radius:14px">${inner}</td></tr></table>`;
  }

  const rows: string[] = [];
  for (let i = 0; i < gridItems.length; i += 2) {
    const right = gridItems[i + 1] ? cellFor(gridItems[i + 1]) : '<td width="50%" class="em-stack"></td>';
    rows.push(`<tr>${cellFor(gridItems[i])}${right}</tr>`);
  }
  return `<tr><td style="padding:${b.sp[6]} ${b.sp[4]}${sectionBg}">${title}${focusHtml}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table></td></tr>`;
}

function renderGallery(p: GalleryProps, b: EmailBrand, ctx: EmailRenderCtx): string {
  // ★ 2026-09-09 full_bleed(세로 1열) — DM 렌더러(2026-07-15 · 패딩·테두리·라운드·간격 0)와 짝. 이메일만 무시하고 있어
  //   기획전 슬라이스(AI 영업 슬라이스 모드)가 셀 패딩·라운드 때문에 벌어지고 모서리가 깎였다. 미설정 = 옛 출력 그대로(회귀 0).
  //   세로 1열에서는 장수 상한도 DM 과 같이 20(슬라이스는 9장을 넘는다) · 격자는 현행 9.
  // ★ 2026-10-19 B-1014-3⑦ 격자에서도 풀화면(DM 렌더 = 배치 무관 패딩 · 라운드 0) · 옛: 세로 1열에서만 읽어 격자의 토글이 눌러도 안 바뀌었다.
  const seamless = p.full_bleed === true;
  const imgs = (p.images || []).filter((x) => x && x.url).slice(0, seamless && p.layout === 'list_1xN' ? 20 : 9);
  if (imgs.length === 0) return '';
  const perRow = p.layout === 'grid_3x3' ? 3 : p.layout === 'list_1xN' ? 1 : 2;
  const w = Math.floor(100 / perRow);
  const title = p.title ? `<div style="font-family:${b.displayFont};font-size:${b.type.h3.size};font-weight:700;color:${b.text};padding:${seamless ? `${b.sp[4]} ${b.sp[4]}` : `0 0 ${b.sp[4]}`};text-align:center">${esc(p.title)}</div>` : '';
  const cellFor = (im: GalleryImage): string => {
    const img = emailImg(im.url, ctx.publicBase);
    const tag = `<img src="${esc(img)}" alt="${esc(im.caption || '')}" width="100%" style="width:100%;display:block;border:0;border-radius:${seamless ? '0' : b.radius.sm}">`;
    const galleryLink = normalizeWebUrl(im.link_url || '');
    const wrapped = /^https?:\/\//i.test(galleryLink) ? `<a href="${esc(galleryLink)}">${tag}</a>` : tag;
    return `<td width="${w}%" valign="top" style="padding:${seamless ? '0' : b.sp[1]}">${wrapped}</td>`;
  };
  const rows: string[] = [];
  for (let i = 0; i < imgs.length; i += perRow) {
    rows.push(`<tr>${imgs.slice(i, i + perRow).map(cellFor).join('')}</tr>`);
  }
  return `<tr><td style="padding:${seamless ? '0' : `${b.sp[6]} ${b.sp[4]}`}">${title}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table></td></tr>`;
}

function renderPromoCode(p: PromoCodeProps, b: EmailBrand): string {
  if (!p.code) return '';
  const desc = p.description ? `<div style="font-size:${b.type.body.size};color:${b.text};margin-bottom:${b.sp[3]}">${esc(p.description)}</div>` : '';
  const codeBox = `<div style="display:inline-block;padding:${b.sp[3]} ${b.sp[6]};background:${b.primarySoft};border:1px dashed ${b.primary};border-radius:${b.radius.sm};font-family:${b.mono};font-size:${b.type.h3.size};font-weight:800;letter-spacing:3px;color:${b.primary}">${esc(p.code)}</div>`;
  const instr = p.instructions ? `<div style="font-size:${b.type.tiny.size};color:${b.textMuted};margin-top:${b.sp[3]}">${esc(p.instructions)}</div>` : '';
  const promoCtaUrl = normalizeWebUrl(p.cta_url || '');
  const cta = /^https?:\/\//i.test(promoCtaUrl)
    ? `<div style="margin-top:${b.sp[4]}">${renderButton({ label: p.cta_label || '사용하기', url: promoCtaUrl, style: 'primary' }, b)}</div>`
    : '';
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]};text-align:center">${desc}${codeBox}${instr}${cta}</td></tr>`;
}

function renderStoreInfo(p: StoreInfoProps, b: EmailBrand): string {
  const rows: string[] = [];
  const line = (label: string, val?: string) => {
    if (val) rows.push(`<div style="font-size:${b.type.small.size};color:${b.text};margin:${b.sp[1]} 0"><span style="color:${b.textMuted}">${label}</span> ${esc(val)}</div>`);
  };
  line('주소', p.address);
  line('전화', p.phone);
  line('운영시간', p.business_hours);
  if (p.website) {
    const wurl = normalizeWebUrl(p.website);
    rows.push(`<div style="font-size:${b.type.small.size};margin:${b.sp[1]} 0"><a href="${esc(wurl)}" style="color:${b.primary};text-decoration:none">${esc(p.website)}</a></div>`);
  }
  // ★ 2026-09-16 (임은지 접수 cmu3lnjg403mgjnlu1fnxdmuc) 이메일 주소·지도 링크가 미리보기에도 발행본에도
  //   안 나갔다 — 이 함수가 `email`·`map_url`을 한 번도 읽지 않았다(DM SSR 622·642행, 편집 캔버스는 둘 다 그린다).
  if (p.email) {
    rows.push(`<div style="font-size:${b.type.small.size};margin:${b.sp[1]} 0"><a href="mailto:${esc(p.email)}" style="color:${b.primary};text-decoration:none">${esc(p.email)}</a></div>`);
  }
  // 지도 = DM과 같은 "매장 위치 보기" 버튼. 버튼 CT(renderButton)를 그대로 써 아웃룩 VML 폴백까지 따라온다.
  const mapUrl = p.map_url ? normalizeWebUrl(p.map_url) : '';
  const mapBtn = /^https?:\/\//i.test(mapUrl)
    ? `<div style="margin-top:${b.sp[4]}">${renderButton({ label: '매장 위치 보기', url: mapUrl, style: 'outline' }, b)}</div>`
    : '';
  if (rows.length === 0 && !mapBtn) return '';
  // ★ 2026-07-07(5) 디자인 2.0 — 평면 전폭 블록 → 헤어라인 보더 카드
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${ROUND_CELL_TABLE}"><tr><td style="padding:${b.sp[5]} ${b.sp[6]};background:${b.bg};border:1px solid ${b.border};border-radius:14px;text-align:center">${rows.join('')}${mapBtn}</td></tr></table></td></tr>`;
}

function renderSns(p: SnsProps, b: EmailBrand): string {
  const ch = (p.channels || [])
    .map((c) => (c && c.url ? { ...c, url: normalizeWebUrl(c.url) } : c))
    .filter((c) => c && c.url && /^https?:\/\//i.test(c.url));
  if (ch.length === 0) return '';
  const labels: Record<string, string> = { instagram: 'Instagram', youtube: 'YouTube', kakao: '카카오', naver: '네이버', facebook: 'Facebook', twitter: 'X' };
  // ★ 2026-09-16 (임은지 접수 cmu3lxucs03mqjnluyeihh7p4) 두 축이 죽어 있었다.
  //   ① 표시 방식(layout)을 이 함수가 한 번도 읽지 않아 무엇을 골라도 같은 줄이 나갔고,
  //      핸들(handle)은 "버튼(라벨 포함)"에서만 쓰는 값인데 역시 아무도 안 읽어 입력칸만 남아 있었다
  //      (DM은 둘 다 소비 · dm-section-renderer 650~670행).
  //   ② 칩 배경이 `<a>` 인라인 `background` 하나뿐이라 아웃룩에서 면이 사라지고 글씨만 남았다
  //      (접수 원문 = "하이웍스에서는 보이는데 아웃룩에서는 안 보인다"). 같은 파일의 CTA 버튼은
  //      `<td>` 배경 + MSO VML 이중인데 SNS만 맨몸이었다 — 그래서 한 메일 안에서 갈렸다.
  // ⛔ 칩 면은 표 셀로 내고 `bgcolor` 속성을 함께 싣는다(아웃룩 Word 엔진이 읽는 유일한 배경 계약).
  //   ⛔ rgba는 그 속성에 못 쓴다 — 워시(primarySoft)는 인라인 style로만 두고, 속성에는 불투명 대체색을 준다.
  const isIcons = (p.layout || 'icons') === 'icons';
  const chipCell = (c: { type: string; url: string; handle?: string }): string => {
    const label = esc(labels[c.type] || c.type);
    // 핸들은 "버튼(라벨 포함)"에서만 붙인다 — 편집기가 그 방식에서만 입력칸을 여는 것과 같은 조건.
    const handle = (!isIcons && c.handle) ? `<span style="color:${b.textMuted};font-weight:500;margin-left:${b.sp[2]}">@${esc(c.handle)}</span>` : '';
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;${ROUND_CELL_TABLE}"><tr>`
      + `<td bgcolor="${b.primarySoftOpaque}" style="background:${b.primarySoft};border:1px solid ${b.border};border-radius:999px;padding:${b.sp[2]} ${b.sp[4]}">`
      + `<a href="${esc(c.url)}" style="font-size:${b.type.small.size};color:${b.primary};text-decoration:none;font-weight:700">${label}${handle}</a>`
      + '</td></tr></table>';
  };
  // 아이콘(원형) = 한 줄에 나란히 · 버튼(라벨 포함) = 세로로 쌓고 핸들까지(DM 배치 미러).
  // ⛔ 표의 한 행은 **줄바꿈되지 않는다.** DM은 flex-wrap이라 채널이 몇 개든 알아서 접히지만,
  //   이메일에서 한 줄에 전부 늘어놓으면 채널 6종에서 본문 폭 600px를 넘어 가로 스크롤이 생기고
  //   모바일에서는 3개만 돼도 넘친다. 그래서 줄당 개수를 고정해 끊는다(여기가 콘텐츠 쪽 폭 계약).
  const perRow = EMAIL_SNS_CHIPS_PER_ROW;
  const rowsOf = (items: typeof ch): typeof ch[] => {
    const out: typeof ch[] = [];
    for (let i = 0; i < items.length; i += perRow) out.push(items.slice(i, i + perRow));
    return out;
  };
  const inner = isIcons
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto">${rowsOf(ch).map((row) => `<tr>${row.map((c) => `<td style="padding:${b.sp[1]} ${b.sp[1]}">${chipCell(c)}</td>`).join('')}</tr>`).join('')}</table>`
    : `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto">${ch.map((c) => `<tr><td style="padding:${b.sp[1]} 0">${chipCell(c)}</td></tr>`).join('')}</table>`;
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]};text-align:center">${inner}</td></tr>`;
}

function renderReviews(p: ReviewsProps, b: EmailBrand): string {
  const items = (p.reviews || []).filter((r) => r && r.body).slice(0, 5);
  if (items.length === 0) return '';
  const title = p.title ? `<div style="font-family:${b.displayFont};font-size:${b.type.h3.size};font-weight:700;color:${b.text};padding:0 0 ${b.sp[4]};text-align:center">${esc(p.title)}</div>` : '';
  const stars = (n: number) => { const r = Math.max(0, Math.min(5, Math.round(Number(n) || 0))); return '★★★★★'.slice(0, r) + '☆☆☆☆☆'.slice(0, 5 - r); };
  // ★ 2026-09-15 임은지 접수(cmu2ao5qn02tjjnlu1spouqzy) · 별 색 = 편집기 별점 색(star_color) → 없으면 강조색(흰 강조색이면 흰 카드 위 별이 안 보였다) ·
  //   평균 줄 = show_average_rating(미지정 = 표시 · 편집기 기본값 · DM SSR renderReviews 미러 · 전에는 이메일이 한 번도 안 읽었다)
  const starColor = p.star_color ? esc(p.star_color) : b.accent;
  const avg = (items.reduce((sum, r) => sum + Math.max(0, Math.min(5, Number(r.rating) || 0)), 0) / items.length).toFixed(1);
  const average = p.show_average_rating !== false
    ? `<div style="padding:0 0 ${b.sp[4]};text-align:center"><span style="font-family:${b.displayFont};font-size:${b.type.h2.size};font-weight:800;color:${b.text}">${avg}</span><span style="color:${starColor};font-size:${b.type.body.size};letter-spacing:2px;margin-left:${b.sp[2]}">★★★★★</span><span style="font-size:${b.type.tiny.size};color:${b.textMuted};margin-left:${b.sp[2]}">(${items.length}건)</span></div>`
    : '';
  // ★ 2026-07-07(5) 디자인 2.0 — 리뷰 = 흰 카드 + 헤어라인 보더 (면 위 면 대비)
  const cards = items.map((r) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:${b.sp[3]};${ROUND_CELL_TABLE}"><tr><td style="padding:${b.sp[4]} ${b.sp[5]};background:${b.cardBg};border:1px solid ${b.border};border-radius:14px"><div style="color:${starColor};font-size:${b.type.body.size};letter-spacing:2px">${stars(r.rating)}</div><div style="font-size:${b.type.body.size};color:${b.text};margin:${b.sp[2]} 0;line-height:1.6">${esc(r.body)}</div><div style="font-size:${b.type.tiny.size};font-weight:600;color:${b.textMuted}">${esc(r.author)}${r.date ? ' · ' + esc(r.date) : ''}</div></td></tr></table>`).join('');
  return `<tr><td style="padding:${b.sp[6]}">${title}${average}${cards}</td></tr>`;
}

// ── 정적 대체(이메일 비호환 블록 → 깨지지 않는 요약 렌더) ──

function renderCountdownStatic(p: CountdownProps, b: EmailBrand): string {
  let dday = '';
  if (p.end_datetime) {
    const end = new Date(p.end_datetime).getTime();
    if (Number.isFinite(end)) {
      const days = Math.ceil((end - Date.now()) / 86400000);
      dday = days > 0 ? 'D-' + days : days === 0 ? 'D-Day' : '';
    }
  }
  if (!dday && !p.urgency_text) return '';
  // ★ 2026-07-07(5) 디자인 2.0 — 그라데이션 밴드 카드 (미지원 클라이언트 solid primary 폴백)
  const ddayTag = dday ? `<div style="font-family:${b.displayFont};font-size:${b.type.hero.size};font-weight:800;color:#ffffff;letter-spacing:1px">${dday}</div>` : '';
  const urgency = p.urgency_text ? `<div style="font-size:${b.type.body.size};color:#ffffff;opacity:0.9;margin-top:${b.sp[2]}">${esc(p.urgency_text)}</div>` : '';
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:${b.sp[6]};background:${b.primary};background-image:${b.heroGrad};border-radius:${b.radius.lg};text-align:center">${ddayTag}${urgency}</td></tr></table></td></tr>`;
}

function renderVideoStatic(p: VideoProps, b: EmailBrand, ctx: EmailRenderCtx): string {
  const url = /^https?:\/\//i.test(p.video_url || '') ? p.video_url : '';
  if (!url) return '';
  const thumb = p.thumbnail_url ? emailImg(p.thumbnail_url, ctx.publicBase) : '';
  const img = thumb ? `<img src="${esc(thumb)}" alt="${esc(p.caption || '영상')}" width="600" style="width:100%;max-width:600px;display:block;border:0;border-radius:${b.radius.md}">` : '';
  const cap = p.caption ? `<div style="font-size:${b.type.small.size};color:${b.textMuted};margin-top:${b.sp[2]};text-align:center">${esc(p.caption)}</div>` : '';
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]}">${img}${cap}<div style="margin-top:${b.sp[3]};text-align:center">${renderButton({ label: '영상 보기', url, style: 'outline' }, b)}</div></td></tr>`;
}

function renderYoutubeStatic(p: YoutubeEmbedProps, b: EmailBrand, ctx: EmailRenderCtx): string {
  const url = /^https?:\/\//i.test(p.video_url || '') ? p.video_url : '';
  if (!url) return '';
  const thumb = p.thumbnail_url ? emailImg(p.thumbnail_url, ctx.publicBase) : '';
  const img = thumb ? `<img src="${esc(thumb)}" alt="YouTube" width="600" style="width:100%;max-width:600px;display:block;border:0;border-radius:${b.radius.md}">` : '';
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]};text-align:center">${img}<div style="margin-top:${b.sp[3]}">${renderButton({ label: 'YouTube에서 보기', url, style: 'outline' }, b)}</div></td></tr>`;
}

function renderInstagramStatic(p: InstagramEmbedProps, b: EmailBrand): string {
  const url = /^https?:\/\//i.test(p.post_url || '') ? p.post_url : '';
  if (!url) return '';
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]};text-align:center">${renderButton({ label: 'Instagram에서 보기', url, style: 'outline' }, b)}</td></tr>`;
}

function renderMapStatic(p: MapStoreLocatorProps, b: EmailBrand): string {
  const stores = (p.stores || []).filter((s) => s && s.name).slice(0, 5);
  if (stores.length === 0) return '';
  // ★ 2026-07-07(5) 디자인 2.0 — 매장별 헤어라인 보더 카드
  const rows = stores.map((s) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:${b.sp[2]};${ROUND_CELL_TABLE}"><tr><td style="padding:${b.sp[3]} ${b.sp[4]};background:${b.bg};border:1px solid ${b.border};border-radius:12px"><div style="font-size:${b.type.body.size};font-weight:700;color:${b.text}">${esc(s.name)}</div><div style="font-size:${b.type.small.size};color:${b.textMuted};margin-top:2px">${esc(s.address)}${s.phone ? ' · ' + esc(s.phone) : ''}</div></td></tr></table>`).join('');
  return `<tr><td style="padding:${b.sp[5]} ${b.sp[6]}">${rows}</td></tr>`;
}

/** ★ 1206 §26-5 A-3 템플릿 블록 메일 판 — 그림 = 블록 등록부(dm-template-blocks) · 여기는 메일 단추 · 절대 주소 · 링크만 넘김(인라인 0) */
function renderTpl(p: TplProps, b: EmailBrand, ctx: EmailRenderCtx): string {
  return renderTplBlockEmail({ block: p.block, age: p.age, palette: p.palette, fields: p.fields }, {
    button: (label, url) => renderButton({ label, url } as CtaButton, b),
    primary: b.primary,
    abs: (src) => emailImg(src, ctx.publicBase),
    link: ctx.dmLink,
  });
}

// 섹션 공통 정렬(section.align)을 props.align으로 주입하는 대상 — 이메일 렌더러가 props.align을 소비하는 타입만
//   (DM 렌더러 withAlign 패턴 미러. 미설정 시 각 타입 기본 유지 = 하위호환)
const EMAIL_ALIGN_AWARE = new Set<string>(['hero', 'header', 'text_card']);

function renderBlock(s: Section, baseBrand: EmailBrand, ctx: EmailRenderCtx, ordinal: number): string {
  const renderable = (EMAIL_BLOCK_WHITELIST as readonly string[]).includes(s.type);
  // 화이트리스트 밖 + 정적 대체 대상도 아님 → 렌더 0(깨진 HTML 차단)
  if (!renderable && EMAIL_INCOMPATIBLE[s.type] !== 'static') return '';
  // ★ 2026-07-12 섹션 공통 스타일 소비 — ①정렬(align 소비 타입만 주입) ②강조색(accent_color → 이 섹션만 primary 파생 재해석)
  if (s.align && EMAIL_ALIGN_AWARE.has(s.type)) {
    s = { ...s, props: { ...(s.props as any), align: s.align } } as Section;
  }
  const accent = (s.accent_color && /^#[0-9a-fA-F]{6}$/.test(s.accent_color.trim())) ? s.accent_color.trim() : '';
  // 강조색 재해석 시 design.palette.primary가 섹션 지정색을 덮지 않게 팔레트 primary만 제거(나머지 아트디렉션 유지).
  const designSansPrimary = ctx.design
    ? { ...ctx.design, palette: { ...(ctx.design.palette || {}), primary: undefined } }
    : ctx.design;
  // ★ 3.0 배경면 dark — 그 섹션만 다크 브랜드 재해석(리터럴 #171717 — DM 다크 패널 원칙).
  //   design.palette.background(라이트 테마의 #ffffff 등)가 다크 재해석을 덮으면 다크 밴드 위
  //   다크 텍스트가 되므로(Codex 3R) 팔레트 background는 제거하고 해석한다.
  const bgKind = (s as { background?: string }).background;
  let b = baseBrand;
  if (bgKind === 'dark') {
    const baseDesign = accent ? designSansPrimary : ctx.design;
    const designForDark = baseDesign
      ? { ...baseDesign, palette: { ...(baseDesign.palette || {}), background: undefined } }
      : baseDesign;
    b = resolveEmailBrand(
      { ...(ctx.brandKit || {}), ...(accent ? { primary_color: accent } : {}), background_color: '#171717' } as NonNullable<EmailRenderCtx['brandKit']>,
      designForDark,
    );
  } else if (accent) {
    // ★ 2026-09-19 흰 면 재해석 = 보정된 킷 위에 사람이 고른 강조색을 그대로 덮는다(킷 강조색만 보정값을 쓴다).
    //   ⛔ 위 dark 분기는 원래 킷 그대로다 — 보정은 흰 글씨·흰 바탕 계약이라 #171717 면에 쓰면 어두운 면 위
    //     어두운 장식이 된다(적대 검토 0919 · 계약 = email-kit-readability.test.ts).
    b = resolveEmailBrand(
      { ...(readableEmailKit(ctx.brandKit, designSansPrimary) || {}), primary_color: accent } as NonNullable<EmailRenderCtx['brandKit']>,
      designSansPrimary,
    );
  }
  // ★ 2026-09-04 남지현 접수 `cmtl3y8c207z2jnotlgv7nz4c` — 블록별 포인트 장식 끄기.
  //   테마(`design.art_direction.accentMotif`)가 번호를 붙이면 그 캠페인의 모든 텍스트 카드에 붙는데,
  //   블록 하나만 빼는 수단이 없었다. 미설정 = 테마를 따른다(현행 출력 무변화).
  //   ⛔ 브랜드 재해석(다크 배경면·섹션 강조색)이 design을 다시 읽어 모티프를 되살리므로 **재해석 뒤에** 덮는다.
  //   장식 축 하나를 끄는 것이라 번호(index)만이 아니라 막대·점·괄호도 함께 꺼진다.
  if ((s as { motif?: string }).motif === 'none' && b.motif !== 'none') b = { ...b, motif: 'none' };
  const treatment = selectEmailTreatment(s.type, (s as { treatment?: string }).treatment);

  let html = '';
  switch (s.type) {
    case 'header':
      html = renderHeader(s.props as HeaderProps, b, ctx); break;
    case 'hero': {
      // ★ 2026-09-19 히어로 사진 아래 문구 밴드는 블록이 스스로 만드는 어두운 면이다. 그 위 헤드라인 강조(마커·밑줄)는
      //   보정 전 킷으로 그린다 — 킷 보정은 흰 면 계약이라 어두운 밴드 위에 쓰면 어두운 워시가 된다(적대 검토 0919).
      //   사람이 고른 블록 강조색·테마 색은 두 값이 같으니 출력 무변화. 어둡게 배경면은 b가 이미 보정 전 킷이다.
      const bOnDark = bgKind === 'dark' ? b : resolveEmailBrand(
        accent ? ({ ...(ctx.brandKit || {}), primary_color: accent } as NonNullable<EmailRenderCtx['brandKit']>) : ctx.brandKit,
        accent ? designSansPrimary : ctx.design,
      );
      html = renderHero(s.props as HeroProps, b, ctx, treatment, ordinal, bOnDark); break;
    }
    case 'text_card':
      html = renderTextCard(s.props as TextCardProps, b, ctx, treatment, ordinal); break;
    case 'cta':
      html = renderCta(s.props as CtaProps, b, treatment); break;
    case 'footer':
      html = renderFooter(s.props as FooterProps, b); break;
    case 'coupon':
      html = renderCoupon(s.props as CouponProps, b, treatment); break;
    case 'product_carousel':
      html = renderProductCarousel(s.props as ProductCarouselProps, b, ctx, treatment); break;
    case 'gallery':
      html = renderGallery(s.props as GalleryProps, b, ctx); break;
    case 'promo_code':
      html = renderPromoCode(s.props as PromoCodeProps, b); break;
    case 'store_info':
      html = renderStoreInfo(s.props as StoreInfoProps, b); break;
    case 'sns':
      html = renderSns(s.props as SnsProps, b); break;
    case 'reviews':
      html = renderReviews(s.props as ReviewsProps, b); break;
    // 정적 대체(이메일 비호환 → 요약)
    case 'countdown':
      html = renderCountdownStatic(s.props as CountdownProps, b); break;
    case 'video':
      html = renderVideoStatic(s.props as VideoProps, b, ctx); break;
    case 'youtube_embed':
      html = renderYoutubeStatic(s.props as YoutubeEmbedProps, b, ctx); break;
    case 'instagram_embed':
      html = renderInstagramStatic(s.props as InstagramEmbedProps, b); break;
    case 'map_store_locator':
      html = renderMapStatic(s.props as MapStoreLocatorProps, b); break;
    case 'tpl':
      html = renderTpl(s.props as TplProps, b, ctx); break;
    default:
      return '';
  }
  if (!html) return '';

  // ★ 3.0 배경면 리듬 — dark(위에서 브랜드 재해석)/soft/tint/gradient. 미설정 = 기존 그대로.
  if (bgKind === 'dark') return wrapBand(html, 'background:#171717');
  if (bgKind === 'soft') return wrapBand(html, `background:${baseBrand.dark ? '#1f1f23' : baseBrand.bg}`);
  if (bgKind === 'tint') return wrapBand(html, `background:${baseBrand.cardBg};background-image:linear-gradient(0deg,${b.primarySoft},${b.primarySoft})`);
  if (bgKind === 'gradient') return wrapBand(html, `background:${baseBrand.cardBg};background-image:linear-gradient(180deg,${b.primarySoft} 0%,rgba(255,255,255,0) 100%)`);
  return html;
}

/** Section[] → 이메일 HTML 문서(600px 중앙 카드). visible=false 제외 + order 정렬.
 *  ★ 2026-07-07(5) 디자인 2.0 — 상단 브랜드 밴드(그라데이션 6px) + 프리헤더(받은편지함 미리보기 텍스트)
 *    + 슬레이트 틴트 바깥 배경 + 카드 보더/그림자 (미지원 클라이언트는 각 요소 우아한 폴백).
 *  ★ 2026-07-13 디자인 3.0 — 완전한 문서 출력(다크모드 meta·모바일 @media·웹폰트 @import) +
 *    섹션 디바이더 + 명시 프리헤더 우선 + EMAIL_FOOTER_SLOT(광고 footer 자리). */
export function renderEmailSections(sections: Section[], ctx: EmailRenderCtx): string {
  // ★ 2026-09-19 (남지현 재오픈 cmu3m03ze03najnlu1fjw857n · cmu3n0fdj03x1jnlua7bfr9h2) 회사 킷 색 보정은 **렌더 엔진 안**.
  //   0915에 AI 자동제작 래퍼에만 넣었더니 편집기 저장·미리보기·발송·기획 제작은 흰 킷을 그대로 실어
  //   D-Day·쿠폰 헤더(흰 면 흰 글씨)와 헤드라인 마커·밑줄이 사라졌다. 규칙 = email-tokens readableEmailKit.
  //   흰 면 브랜드를 정하는 두 자리(여기 · renderBlock 블록 강조색 분기)에만 쓰고, 어둡게 배경면 재해석은 원래 킷 그대로.
  const b = resolveEmailBrand(readableEmailKit(ctx.brandKit, ctx.design), ctx.design);
  const ordered = (sections || [])
    .filter((s) => s.visible !== false)
    .sort((a, c) => (a.order || 0) - (c.order || 0));
  const rendered: Array<{ type: string; html: string }> = [];
  for (const s of ordered) {
    const html = renderBlock(s, b, ctx, rendered.length + 1);
    if (html) rendered.push({ type: s.type, html });
  }
  // ★ 3.0 섹션 디바이더 — 헤더 뒤/푸터 앞은 자기 보더가 있어 제외
  const div = dividerRow(b);
  let inner = '';
  for (let i = 0; i < rendered.length; i++) {
    if (i > 0 && div && rendered[i - 1].type !== 'header' && rendered[i].type !== 'footer') inner += '\n' + div;
    inner += '\n' + rendered[i].html;
  }
  // 프리헤더 — 명시(design.preheader) 우선, 없으면 본문 첫 텍스트 90자(기존 동작). &zwnj; 패딩 = 뒤 본문 노출 차단.
  const explicitPre = String(ctx.design?.preheader || '').replace(/\s+/g, ' ').trim();
  const preText = (explicitPre || extractEmailText(ordered, { noLinks: true }).replace(/\s+/g, ' ').trim()).slice(0, 90);
  const preheader = preText
    ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${esc(preText)}${'&nbsp;&zwnj;'.repeat(24)}</div>`
    : '';
  const bandRow = `<tr><td style="height:6px;font-size:0;line-height:0;background:${b.primary};background-image:${b.bandGrad};border-radius:${b.radius.xl} ${b.radius.xl} 0 0">&nbsp;</td></tr>`;
  // ★ 2026-09-08 (남지현 접수 `cmtqsp5uw09yujnot3k93uh62` "메일 수신 시 가로 폭 정렬") 폭을 px로 싣는다.
  //   종전 `max-width:600px;width:100%`는 600을 지키는 근거가 max-width 하나뿐이었다 — 인라인 `width:100%`가
  //   HTML `width="600"` 속성을 덮으므로, max-width를 해석하지 않는 뷰어에서는 카드가 **부모 컨테이너 폭까지**
  //   늘어난다(부모 1000px 가정 로컬 측정: 600 → 976 · 접수 원문 = "가로 폭이 넓게 보입니다").
  //   좁은 화면은 아래 `@media (max-width:600px){.em-shell{width:100% !important}}`가 푼다(덮는 쪽 = 그 규칙).
  //   ⛔ 그 미디어쿼리를 지우면 좁은 화면이 600px에 갇힌다. 폭 계약은 이 두 줄이 한 쌍이다.
  const shellStyle = `width:600px;max-width:600px;background:${b.cardBg};border:1px solid ${b.border};border-radius:${b.radius.xl};overflow:hidden;box-shadow:0 12px 32px rgba(15,23,42,0.08),0 2px 6px rgba(15,23,42,0.05);font-family:${b.fontFamily}`;
  const outer = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${b.shellBg};margin:0;padding:0"><tr><td align="center" class="em-outer" style="padding:${b.sp[6]} ${b.sp[3]} ${b.sp[8]}"><table role="presentation" width="600" cellpadding="0" cellspacing="0" class="em-shell" style="${shellStyle}">${bandRow}${inner}</table></td></tr></table>`;
  // 다크모드: 셸이 이미 다크면 그대로, 라이트면 다크 선호 클라이언트에서 바깥 배경만 짙게(카드는 설계 색 유지).
  const darkPrefBg = b.dark ? b.shellBg : '#18181b';
  return `<!DOCTYPE html>
<html lang="ko" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<style>
${emailSelfHostFontImport(ctx.publicBase || 'https://hanjul.ai', ctx.design?.font_display, ctx.design?.font_family, ctx.brandKit?.font_display, ctx.brandKit?.font_family)}
html,body{margin:0 !important;padding:0 !important}
table{border-collapse:collapse}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
@media (max-width:600px){
  .em-outer{padding:0 !important}
  .em-shell{width:100% !important;border-radius:0 !important}
  .em-stack{display:block !important;width:100% !important;box-sizing:border-box !important}
  .em-hero{padding:36px 20px !important}
}
@media (prefers-color-scheme:dark){
  body,.em-body{background:${darkPrefBg} !important}
}
</style>
</head>
<body class="em-body" style="margin:0;padding:0;background:${b.shellBg};-webkit-text-size-adjust:100%">
${preheader}
${outer}
${EMAIL_FOOTER_SLOT}
</body>
</html>`;
}

/** Section[]에서 순수 텍스트 본문 추출(이미지 차단 환경 대비).
 *  ★ 1206 §26-5 C-4 템플릿 블록(`tpl`) = 칸 표 순서의 글 칸 + 단추 「글 주소」 · 이벤트 알림 주소 = ctx.dmLink(받는 분마다) · 없으면 시험 링크
 *  · noLinks = 미리 보기 글 기본값(주소 줄 0) · tpl 없는 섹션 = 옛 출력 그대로. */
export function extractEmailText(sections: Section[], ctx: { dmLink?: EmailRenderCtx['dmLink']; noLinks?: boolean } = {}): string {
  const lines: string[] = [];
  for (const s of sections || []) {
    if (s.visible === false) continue;
    if (s.type === 'tpl') { lines.push(...tplEmailText(s.props, ctx.dmLink, !ctx.noLinks)); continue; }
    const p = s.props as Record<string, unknown>;
    for (const key of ['headline', 'sub_copy', 'body', 'discount_label', 'brand_name']) {
      const v = p?.[key];
      if (typeof v === 'string' && v.trim()) lines.push(v.trim());
    }
  }
  return lines.join('\n');
}
