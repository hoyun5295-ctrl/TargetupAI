/**
 * ★ 2026-09-05 AI 영업 아웃리치 : 재료 수집 CT (상품 · 이미지 후보 · 딥링크 · 법정 표기 · 이미지 실측)
 * 설계 = docs/2026-09-05-ai-sales-outreach-refinement-design.md A-10 · A-10b · A-11(프로토타입 `scratch/proto/proto-lib.ts` 이식)
 *
 * 두 층으로 나뉜다.
 *  ① 순수 층(HTML 문자열만 받는다 · 네트워크 0): extractProducts · discoverProductLinks · extractImageCandidates ·
 *     findLinkByText · extractLegal · readImageSize · parseProductPage. 전부 export = 계약 테스트 대상.
 *  ② 네트워크 층(가드 fetch 재사용): fetchProductPageGuarded(1홉 · 같은 호스트만) · measureImageGuarded(직접 받아 폭·높이 확인 · 사본 저장).
 *
 * 규율:
 * - 새 fetch 경로를 만들지 않는다. HTML = `fetchHtmlGuarded`, 이미지 = 호출부가 넘긴 `fetchImageGuarded`(produce.ts 소유 · SSRF 가드 동일).
 * - 이미지 폭 게이트(갤러리 600 · 상품 400)는 상수 1곳. 미만은 탈락(흐릿한 썸네일이 산출물에 실리던 원인).
 * - 속성값의 HTML 엔티티(&amp;)는 절대화 직전에 푼다(29CM 전 이미지 404의 원인).
 * - 사본 저장은 기존 스튜디오 저장 경로(writeTempBuffer/moveTempToPermanent)만 쓴다(핫링크 0 · 파기 시 함께 삭제).
 */
import { fetchHtmlGuarded } from './dm/dm-brand-extractor';

/** 아웃리치 HTML 수집 옵션 — 공용 기본(200KB · 5초)은 og 메타용이라 상품·갤러리가 잘린다(이니스프리 395KB 실측 · 0905). 홈·행사 상세·상품 상세 전부 이것으로. */
export const OUTREACH_FETCH_OPTS = { maxBytes: 800_000, timeoutMs: 10_000 } as const;
export const OUTREACH_GALLERY_MIN_WIDTH = 600;
export const OUTREACH_PRODUCT_MIN_WIDTH = 400;
/** 사본으로 저장할 원본 상한(리사이즈 없음 · 이메일 임베드 용량 고려) */
export const OUTREACH_MEDIA_MAX_BYTES = 1_500_000;

export interface OutreachProduct {
  name: string;
  price: number | null;
  discount_price: number | null;
  image_url: string;
  link_url: string;
  /** ★ 2026-09-06 재료 v2(선택 · 카드 원문에 문자열로 있을 때만 · 없으면 키 자체가 없다) */
  discount_rate?: number;
  rating?: number;
  review_count?: number;
  badges?: string[];
  /** ★ v3 수상·순위·인증 원문 조각(상세 페이지 · ≤3 · parseProductAwards) */
  awards?: string[];
}

/** ★ 2026-09-06 배너 후보 상세(문서 순서 · alt 동반) — extractImageCandidates 는 이것의 url 투영이다(동작 무변경) */
export interface ImageCandidateDetail { url: string; alt: string; order: number }

/**
 * ★ 2026-09-06 v3 이벤트 목록 카드(재료 1순위 · 설계서 §5-1) — 카드 1개 = 행사 1개 = {제목 · 기간 원문 · 배너 원 URL · 상세 링크}.
 * title·periodRaw 는 HTML 원문 문자열이라 재대조를 통과하고, endDate 가 미래면 면허가 AI 0회로 난다(판정은 호출자 isFutureDate).
 */
export interface OutreachEventCard {
  title: string;
  periodRaw: string | null;
  startDate: string | null;
  endDate: string | null;
  /** 배너 원 URL(사본은 제작 단계 · 확인 화면은 원 URL 표시만) */
  imageUrl: string | null;
  linkUrl: string;
  order: number;
  /** ★ 2026-09-09 v4 카드 출처 — 이벤트 목록(기본 · 키 없음) / 홈에 걸린 프로모션·기획 페이지(슬라이스 판정 통과 · 코드가 세운 카드) */
  source?: 'event_list' | 'promo_page';
  /** ★ v4 오늘 홈에 링크돼 있었는가 — 종료일이 없을 때 "진행 중" 판정의 근거(불변 42) */
  homeLinked?: boolean;
}

/** ★ 2026-09-06 사회적 증거(원문 문자열 그대로 · 혜택 수치가 아니다 · 없으면 null) */
export interface ProofSignals { reviewTotal: number | null; rating: number | null; rankLabel: string | null }

// ===== 문자열 유틸 =====

export function decodeHtmlEntities(s: string): string {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}

/** 태그를 걷어 글만 남긴다 · script·style·noscript·template·svg 블록은 본문째 버린다(토니모리 실측: JS 주석 "본인인증" 이 수상 문구로 잡혔다) */
function stripTags(s: string): string {
  return decodeHtmlEntities(s.replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** 상대·엔티티 섞인 URL을 절대 URL로. CDN 리사이저 폭이 과대하면 1200으로 낮춘다(용량 상한 회피). 실패 = null. */
export function absolutizeAssetUrl(raw: string, base: string): string | null {
  try {
    const u = new URL(decodeHtmlEntities(raw.trim()), base);
    for (const k of ['width', 'w']) {
      const v = Number(u.searchParams.get(k));
      if (v > 1400) u.searchParams.set(k, '1200');
    }
    const out = u.toString();
    return /^https?:\/\//i.test(out) ? out : null;
  } catch {
    return null;
  }
}

export function cleanProductName(n: string): string {
  return String(n || '').replace(/\s+/g, ' ')
    .replace(/\s*(판매가|소비자가|할인가|정가|적립금|회원가|쿠폰가|리뷰\s*\d+|품절|SOLD OUT)\s*$/i, '')
    .replace(/\s*(판매가|소비자가|할인가|정가)\s*$/i, '')
    .trim();
}

/** 상품 식별 키(중복 병합용) : 쿼리 식별자 → 한글 slug 경로 → 경로 식별자 → 이름 앞 40자 */
export function productKey(p: { name: string; link_url: string }): string {
  let dec = p.link_url;
  try { dec = decodeURIComponent(p.link_url); } catch { /* 그대로 */ }
  const m = p.link_url.match(/(?:product_no|goodsNo|goods_no|productId|prdNo|itemId|pid|goodsId|itemNo)=(\w+)/i)
    || dec.match(/\/product\/[^/]+\/(\d{2,})\//i)
    || p.link_url.match(/\/(?:products?|goods|item|prd|dp\/product)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : p.name.slice(0, 40);
}

export function isBadProductImage(u: string): boolean {
  return /(icon_|\/icon\/|og_image|share[-_]?image|\/web\/24_renewal\/|logo|placeholder|noimage|no_image)/i.test(u);
}

function bestImgFromTag(tag: string, base: string): string | null {
  const m = tag.match(/(?:ec-data-src|data-src|data-original|data-lazy|data-echo|data-srcset)=["']([^"']+)["']/i)
    || tag.match(/srcset=["']([^"']+)["']/i)
    || tag.match(/\ssrc=["']([^"']+)["']/i);
  if (!m) return null;
  let cand = m[1];
  if (/\s\d+[wx]/.test(cand)) {
    // srcset: 가장 큰 디스크립터
    const parts = cand.split(',').map((p) => p.trim().split(/\s+/)).map(([u, d]) => ({ u, d: Number((d || '0').replace(/[wx]/, '')) || 0 }));
    parts.sort((a, b) => b.d - a.d);
    cand = parts[0].u;
  }
  if (/^data:/.test(cand)) return null;
  return absolutizeAssetUrl(cand, base);
}

function bestImgInBlock(inner: string, base: string): string | null {
  const tags = inner.match(/<img[^>]*>/gi) || [];
  for (const t of tags) {
    const u = bestImgFromTag(t, base);
    if (u && !isBadProductImage(u) && !/\.svg(\?|$)|\.gif(\?|$)/i.test(u)) return u;
  }
  return null;
}

const PRICE_RE = /(\d{1,3}(?:,\d{3})+|\d{4,7})\s*원/g;
const NAME_NOISE_RE = /\b(SALE|BEST|NEW|HOT|장바구니|찜|리뷰|구매|바로가기|쿠폰|관심상품|미리보기)\b/gi;

function pickName(text: string): string {
  return text.replace(PRICE_RE, ' ').replace(/\d{1,3}\s*%/g, ' ').replace(NAME_NOISE_RE, ' ')
    .split(/\s{2,}|\|/).map((s) => s.trim()).filter((s) => s.length >= 4).sort((a, b) => b.length - a.length)[0] || '';
}

function pricesOf(text: string): number[] {
  return Array.from(text.matchAll(PRICE_RE)).map((x) => Number(x[1].replace(/,/g, ''))).filter((n) => n >= 1000 && n < 10_000_000);
}

/** 쇼핑몰 목록 마크업 휴리스틱(순수): <a> 또는 <li> 안에 <img>와 "N원"이 함께 있으면 상품 카드로 본다. */
export function extractProducts(html: string, base: string, max = 12): OutreachProduct[] {
  const out: OutreachProduct[] = [];
  const seen = new Set<string>();
  const push = (inner: string, href: string) => {
    const text = stripTags(inner);
    const prices = pricesOf(text);
    if (prices.length === 0) return;
    const link = absolutizeAssetUrl(href, base);
    const image = bestImgInBlock(inner, base);
    if (!link || !image) return;
    const name = pickName(text);
    if (!name || name.length < 4) return;
    const key = name.slice(0, 40);
    if (seen.has(key)) return;
    seen.add(key);
    const sorted = [...prices].sort((a, b) => a - b);
    const item: OutreachProduct = {
      name: cleanProductName(name).slice(0, 80),
      price: sorted[sorted.length - 1],
      discount_price: sorted.length > 1 && sorted[0] < sorted[sorted.length - 1] ? sorted[0] : null,
      image_url: image,
      link_url: link,
    };
    // ★ 2026-09-06 재료 v2 — 카드 원문에 문자열로 있는 값만(계산·추정 0). 할인율은 가격 쌍이 있을 때만(단독 %는 잡음).
    const rr = text.match(/(?:^|[^\d.])([1-5]\.\d)\s*\(\s*(\d{1,3}(?:,\d{3})*|\d{1,7})\s*\)/);
    if (rr) { item.rating = Number(rr[1]); item.review_count = Number(rr[2].replace(/,/g, '')); }
    const pr = text.match(/(?:^|[^\d])(\d{1,2})\s*%/);
    if (pr && item.discount_price !== null) item.discount_rate = Number(pr[1]);
    const badges = Array.from(new Set((text.match(/\b(NEW|SALE|HOT|GIFT|BEST)\b/g) || []).map((b) => b.toUpperCase())));
    if (badges.length) item.badges = badges;
    out.push(item);
  };
  const aRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = aRe.exec(html)) !== null && out.length < max) {
    if (m[2].length > 6000 || !/<img\b/i.test(m[2])) continue;
    push(m[2], m[1]);
  }
  if (out.length < 3) {
    const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
    let l: RegExpExecArray | null;
    while ((l = liRe.exec(html)) !== null && out.length < max) {
      const inner = l[1];
      if (inner.length > 8000 || !/<img\b/i.test(inner)) continue;
      const href = inner.match(/href=["']([^"'#]+)["']/i);
      if (!href) continue;
      push(inner, href[1]);
    }
  }
  const uniq: OutreachProduct[] = [];
  const keys = new Set<string>();
  for (const p of out) {
    const k = productKey(p);
    if (keys.has(k) || isBadProductImage(p.image_url)) continue;
    keys.add(k);
    uniq.push(p);
  }
  return uniq;
}

// ===== ★ 2026-09-06 v3 이벤트 목록 카드(순수 · 네트워크 0 · 설계서 §5-1) =====

/** 연·월·일 표기(jobs.ts FULL_DATE_RE 와 같은 형태 · 카드 안 기간 줄 위치 찾기용) */
const CARD_DATE_RE = /(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})(?!\d)/g;
/** 첫 날짜 바로 뒤의 "(일) (시각) ~ 둘째 날짜" · 범위 끝을 정한다 */
const CARD_RANGE_SECOND_RE = /^\s*(?:일)?\s*(?:\([월화수목금토일]\))?\s*(?:\d{1,2}:\d{2}(?::\d{2})?)?\s*(?:[~\-–]|부터)\s*(?:[~\-–]\s*)?(?:20\d{2}\s*[.\-\/년]\s*\d{1,2}\s*[.\-\/월]\s*\d{1,2})(?!\d)/;
const CARD_PERIOD_TAIL_RE = /^(?:\s*\d{1,2}:\d{2}(?::\d{2})?)?\s*(?:일)?\s*(?:까지|마감|종료)?/;
const CARD_LINK_BAD_RE = /\/(login|join|cart|mypage|member|logout)/i;
const CARD_EVENT_LINK_RE = /event|promotion|promo|이벤트|기획전|행사/i;

/** 연도 없는 기간 표기("9.1(화) ~ 9.6(일)" · "9/1 ~ 9/30" · "9월 1일 ~ 9월 30일") — 표시용 원문일 뿐 면허(종료일) 판정에는 쓰지 않는다 */
const YEARLESS_RANGE_RE = /(\d{1,2}\s*(?:[./]|월\s*)\s*\d{1,2}\s*일?(?:\s*\([월화수목금토일]\))?)\s*[~\-–]\s*(\d{1,2}\s*(?:[./]|월\s*)\s*\d{1,2}\s*일?(?:\s*\([월화수목금토일]\))?)/;
/** 두 자리 연도 + 요일 괄호("26.9.6(일)") — 마크업 속성(ap-click-data 등)에만 있는 몰(이니스프리)의 종료일 원천 · 요일 괄호가 있어야 날짜다 */
const YY_DATE_RE = /\b(2\d)\.(\d{1,2})\.(\d{1,2})(?=\s*\([월화수목금토일]\))/g;

/** 카드 텍스트에서 기간 줄 원문(첫 날짜부터 마지막 날짜 + 시각·까지 꼬리) · 연도 있는 표기가 없으면 연도 없는 범위 표기 · 없으면 null */
function periodRawOf(text: string): string | null {
  const ms = Array.from(text.matchAll(CARD_DATE_RE));
  if (ms.length === 0) {
    const y = text.match(YEARLESS_RANGE_RE);
    return y ? y[0].replace(/\s+/g, ' ').trim().slice(0, 60) : null;
  }
  const first = ms[0];
  const start = Math.max(0, (first.index || 0) - 8);
  const lead = text.slice(start, first.index || 0);
  const leadTrim = /(?:기간|일정)\s*[:：]?\s*$/.test(lead) ? lead.slice(lead.search(/기간|일정/)) : '';
  // 첫 날짜 뒤에 "~ 둘째 날짜" 가 바로 이어지면 거기까지 · 아니면 첫 날짜까지(토니모리 실측: "신청 기간 : A ~ B 응모 : 88명 후기 작성 : C ~ D" 에서 D 까지 늘어나 종료일이 후기 작성일이 됐다)
  const firstEnd = (first.index || 0) + first[0].length;
  const second = text.slice(firstEnd, firstEnd + 40).match(CARD_RANGE_SECOND_RE);
  const endIdx = second ? firstEnd + (second.index || 0) + second[0].length : firstEnd;
  const tail = (text.slice(endIdx, endIdx + 16).match(CARD_PERIOD_TAIL_RE) || [''])[0];
  return (leadTrim + text.slice(first.index || 0, endIdx) + tail).replace(/\s+/g, ' ').trim().slice(0, 60) || null;
}

/** 날짜·구분자만으로 된 글인가(제목으로 쓰면 안 되는 것 · "9.1(화) ~ 9.6(일)") — 글자(한글·영문) 2자 미만 */
/** ★ v4 상품 링크로 보이는 경로(상세 id 동반) */
const RENDERED_PRODUCT_LINK_RE = /\/(?:products?|goods|item|detail|prd)(?:\/|\?)[^\s"']*\d|goods_no=|productNo=|goodsNo=|prdNo=|itemNo=/i;
/** ★ v4 이름이 못 되는 alt(일반 낱말) — 앵커 문구로 폴백하고, 그것도 없으면 카드가 아니다 */
const GENERIC_ALT_RE = /^(?:이미지|배너|썸네일|상품\s*이미지|베스트\s*셀러\s*이미지|대표\s*이미지|product\s*image\d*|image\d*|img\d*|banner\d*|thumb(?:nail)?\d*|photo\d*)$/i;

/**
 * ★ 2026-09-09 v4 렌더 DOM 의 상품 카드(순수) — SPA 몰의 홈은 정적 HTML 에 상품이 없고, 렌더된 DOM 의 카드에는 가격이 없는 경우가 많다(톤28).
 * 상품 링크 + <img> 가 있는 앵커를 카드로 본다. 이름 = img alt(일반 alt 면 앵커 문구 · 그것도 없으면 제외) · 가격 = 카드 안 "N원"(없으면 null) · 이미지 = 카드 첫 이미지(로고류 제외) · 같은 링크 1번 · 같은 호스트 · 문서 순서.
 * 가격이 없는 상품은 렌더러가 가격 줄을 비운다(dm/email 캐러셀 · 0원 표기 0).
 */
export function extractRenderedProductCards(html: string, base: string, max = 12): OutreachProduct[] {
  let host = '';
  try { host = new URL(base).hostname; } catch { return []; }
  const out: OutreachProduct[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = re.exec(html)) !== null && scanned < 600 && out.length < max) {
    scanned++;
    const inner = m[2];
    if (inner.length > 20_000 || !/<img\b/i.test(inner)) continue;
    const link = absolutizeAssetUrl(m[1].replace(/&amp;/g, '&').trim(), base);
    if (!link || !RENDERED_PRODUCT_LINK_RE.test(link)) continue;
    try { if (new URL(link).hostname !== host) continue; } catch { continue; }
    const key = link.replace(/#.*$/, '');
    if (seen.has(key)) continue;
    const image = bestImgInBlock(inner, base);
    if (!image) continue;
    const alt = decodeHtmlEntities((inner.match(/<img\b[^>]*\salt=["']([^"']*)["']/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
    let name = alt && !GENERIC_ALT_RE.test(alt) ? alt : '';
    if (!name) {
      const text = stripTags(inner.replace(/<img\b[^>]*>/gi, ' '));
      name = text.replace(PRICE_RE, ' ').replace(/\d{1,3}\s*%/g, ' ').replace(NAME_NOISE_RE, ' ')
        .split(/\s{2,}|\|/).map((s) => s.trim()).filter((s) => s.length >= 4 && !isDateLikeText(s)).sort((a, b) => b.length - a.length)[0] || '';
    }
    const cardText = stripTags(inner);
    let prices = pricesOf(cardText);
    // ★ v4-2 "원" 없는 몰(톤28: "펩타시카 새벽크림 2.0 50g 34,200") — 카드 문구 **끝**의 천 단위 숫자 1~2개만 가격으로 본다(리뷰·평점·개수 뒤의 숫자는 제외). 이름에서 그 숫자를 뗀다.
    const tail = cardText.match(/(?:^|\s)((?:\d{1,3}(?:,\d{3})+)(?:\s+\d{1,3}(?:,\d{3})+)?)\s*$/);
    if (!prices.length && tail && !/(?:리뷰|후기|평점|개|건|명|점)\s*$/.test(cardText.slice(0, cardText.length - tail[1].length).trim())) {
      prices = tail[1].split(/\s+/).map((s) => Number(s.replace(/,/g, ''))).filter((n) => n >= 1000 && n < 10_000_000);
    }
    // 이름 꼬리의 가격·리뷰 수("… 34,200" · "… 리뷰 1,234" · "… 45,000 40,500")를 뗀다
    name = cleanProductName(name.replace(/(?:\s+(?:리뷰|후기|평점|구매|판매)?\s*\d{1,3}(?:,\d{3})+\s*(?:개|건|명|점|원)?)+\s*$/, '')).slice(0, 80);
    if (!name || name.length < 2) continue;
    const sorted = [...prices].sort((a, b) => a - b);
    const price = sorted.length ? sorted[sorted.length - 1] : null;
    const discount = sorted.length > 1 && sorted[0] < (price as number) ? sorted[0] : null;
    seen.add(key);
    out.push({ name, price, discount_price: discount, image_url: image, link_url: key });
  }
  return out;
}

export function isDateLikeText(t: string): boolean {
  const rest = String(t || '').replace(/\([월화수목금토일]\)/g, '').replace(/[\d\s.\-–~/:()년월일시분초까지기간부터]/g, '');
  return !/[가-힣A-Za-z]{2,}/.test(rest);
}

/**
 * 카드 제목(순수) — 제목 요소가 먼저: class 에 tit·title·subject 가 든 요소 → strong·h1~6 → img alt(4자 이상 · 파일명 아님) → 기간을 뺀 본문 첫 조각. 날짜만인 후보는 건너뛴다.
 * 이니스프리 = `<strong>6주년 감사제 ~50%<br>혜태마켓X블랙티</strong>`(첫 줄은 `<p class="date">`) · 아이소이 = `<span class="…_tit__">`.
 */
function titleFromCardBlock(inner: string, textMinusPeriod: string): string {
  const cands: string[] = [];
  const byClass = inner.match(/<(span|p|div|h[1-6]|strong|em|b|dt|dd)\b[^>]*class=["'][^"']*(?:tit|title|subject|subj)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i);
  if (byClass) cands.push(stripTags(byClass[2]));
  const byStrong = inner.match(/<(strong|h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/i);
  if (byStrong) cands.push(stripTags(byStrong[2]));
  const byAlt = inner.match(/<img\b[^>]*\salt=["']([^"']{4,})["']/i);
  if (byAlt) { const a = decodeHtmlEntities(byAlt[1]).replace(/\s+/g, ' ').trim(); if (!/\.(jpe?g|png|webp|gif)$/i.test(a)) cands.push(a); }
  cands.push(...textMinusPeriod.replace(/(?:기간|일정)\s*[:：]?/g, ' ').replace(/\s+/g, ' ').trim().split(/\s{2,}|\|/).map((s) => s.trim()));
  for (const c of cands) {
    const t = String(c || '').replace(/\s+/g, ' ').trim();
    if (t.length >= 2 && !isDateLikeText(t)) return t;
  }
  return '';
}

/**
 * 이벤트 목록 페이지 HTML → 카드 배열(순수). 카드 = `<a href>`(안에 img + 기간 표기 또는 "기간" 낱말) → 부족하면 `<li>`(안의 첫 href).
 * title = 기간 줄을 뺀 첫 조각(80자) · periodRaw = 기간 줄 원문(60자) · 날짜 파서는 주입(parsePeriod · jobs.ts parseLicensedEndDate) · 같은 호스트 · 같은 링크 중복 제거 · 최대 6.
 * 카드 제목·기간은 HTML 원문 문자열이라 재대조를 통과하고, 종료일이 미래면 면허가 AI 0회로 난다(판정은 호출자).
 */
export function extractEventListCards(
  html: string, base: string,
  parsePeriod: (raw: string) => { start: string | null; end: string | null },
  max = 8,
): OutreachEventCard[] {
  let host = ''; let baseSeg = ''; let baseKey = '';
  try { const b = new URL(base); host = b.hostname; baseSeg = (b.pathname.split('/').filter(Boolean)[0] || '').toLowerCase(); baseKey = b.origin + b.pathname; } catch { return []; }
  const segOf = (u: string): string => { try { return (new URL(u).pathname.split('/').filter(Boolean)[0] || '').toLowerCase(); } catch { return ''; } };
  const out: OutreachEventCard[] = [];
  const seen = new Map<string, number>(); // link → out 인덱스
  // lead = 앵커 앞 감싸는 요소(<li>·<div> 여는 태그 · 속성만) — 이니스프리는 종료일이 감싸는 div 의 ap-click-data 에만 있다
  const push = (inner: string, href: string, lead = '') => {
    if (out.length >= max) return;
    if (inner.length > 12_000 || !/<img\b/i.test(inner)) return;
    const text = stripTags(inner);
    if (!text || text.length < 4) return;
    const periodRaw = periodRawOf(text);
    const link = absolutizeAssetUrl(href, base);
    if (!link) return;
    try { if (new URL(link).hostname !== host) return; } catch { return; }
    if (CARD_LINK_BAD_RE.test(link)) return;
    const key = link.replace(/#.*$/, '');
    if (key.replace(/\?.*$/, '') === baseKey) return; // 목록 페이지 자기 링크(로고 등)
    // 기간이 없는 카드는 링크가 행사성이거나(아이소이 "[2026 OUTLET] 최대 83% 특가전") 목록 페이지와 같은 첫 경로 조각일 때만(토니모리 /plan/… 기획전 · 면허는 없다)
    if (!periodRaw && !/기간/.test(text) && !CARD_EVENT_LINK_RE.test(link) && !(baseSeg && segOf(link) === baseSeg)) return;
    const prevIdx = seen.get(key);
    // 같은 링크가 두 번(상단 배너 → 목록 카드 · 이니스프리 "추석선물" 배너 뒤에 기간 있는 같은 행사 카드): 기간이 있는 뒤 카드가 앞 배너를 덮는다(자리는 그대로)
    if (prevIdx !== undefined && (!periodRaw || out[prevIdx].periodRaw)) return;
    const body = periodRaw ? text.replace(periodRaw, ' ') : text;
    const title = titleFromCardBlock(inner, body);
    if (!title || title.length < 2) return;
    let p = periodRaw ? parsePeriod(periodRaw) : { start: null, end: null };
    if (!p.end) {
      // 연도가 본문에 없으면 마크업 속성의 두 자리 연도 날짜("26.9.1(화) ~ 26.9.6(일)")로 종료일을 읽는다(원문 문자열 · 계산 0)
      const yy = Array.from((lead + inner).matchAll(YY_DATE_RE)).map((m) => `20${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
      if (yy.length) p = parsePeriod(yy.length >= 2 ? `${yy[0]} ~ ${yy[yy.length - 1]}` : `${yy[0]} 까지`);
    }
    const card: OutreachEventCard = {
      title: title.slice(0, 80),
      periodRaw,
      startDate: p.start,
      endDate: p.end,
      imageUrl: bestImgInBlock(inner, base),
      linkUrl: link,
      order: prevIdx !== undefined ? prevIdx : out.length,
    };
    if (prevIdx !== undefined) { out[prevIdx] = card; return; }
    seen.set(key, out.length);
    out.push(card);
  };
  const aRe = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = aRe.exec(html)) !== null && out.length < max) {
    const before = html.slice(Math.max(0, m.index - 800), m.index);
    const li = before.lastIndexOf('<li');
    push(m[2], m[1], li >= 0 ? before.slice(li) : before.slice(-300));
  }
  if (out.length < 2) {
    const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
    let l: RegExpExecArray | null;
    while ((l = liRe.exec(html)) !== null && out.length < max) {
      const href = l[1].match(/href=["']([^"'#]+)["']/i);
      if (href) push(l[1], href[1]);
    }
  }
  return out;
}

/** 태그의 width/height 속성이 둘 다 작으면 아이콘·메뉴 썸네일로 본다(실측 없이 거르는 1차 신호 · 속성이 없으면 모른다) */
function isTinyByAttr(tag: string): boolean {
  const w = Number((tag.match(/\swidth=["']?(\d+)/i) || [])[1]);
  const h = Number((tag.match(/\sheight=["']?(\d+)/i) || [])[1]);
  return Number.isFinite(w) && w > 0 && w < 200 && Number.isFinite(h) && h > 0 && h < 200;
}

/** 이미지 후보(순수): og:image 계열 + img(src·data-src·srcset) + <source srcset>. 로고·추적 픽셀·크기 속성 200px 미만 배제 · 확장자 없는 CDN URL 허용 · 상한 24(뒤 실측이 큰 것부터 고른다).
 *  ★ 2026-09-06 상세 판(alt·문서 순서 동반) — 기존 extractImageCandidates 는 이것의 url 투영이라 출력이 문자 단위로 같다. */
export function extractImageCandidatesDetailed(html: string, base: string, max = 24): ImageCandidateDetail[] {
  const found: Array<{ raw: string; alt: string }> = [];
  for (const re of [
    /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/gi,
  ]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) found.push({ raw: m[1], alt: '' });
  }
  const tagRe = /<(?:img|source)\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = tagRe.exec(html)) !== null && scanned < 200) {
    scanned++;
    if (isTinyByAttr(m[0])) continue;
    const u = bestImgFromTag(m[0], base);
    if (!u) continue;
    const alt = decodeHtmlEntities((m[0].match(/\salt=["']([^"']*)["']/i) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    found.push({ raw: u, alt });
  }
  const out: ImageCandidateDetail[] = [];
  const seen = new Set<string>();
  for (const f of found) {
    const u = absolutizeAssetUrl(f.raw, base);
    if (!u) continue;
    if (/(logo|icon|favicon|sprite|\/(?:menu|nav|gnb)\/|banner_top|btn_|\.svg(\?|$)|\.gif(\?|$)|1x1|pixel|blank|share[-_]?image|og_image|\/web\/24_renewal\/)/i.test(u)) continue;
    if (/(ct\.pinterest\.com|facebook\.com\/tr|google-analytics|doubleclick|googletagmanager|analytics\.|\/tr\?|\/pixel)/i.test(u)) continue;
    if (seen.has(u)) continue;
    seen.add(u);
    out.push({ url: u, alt: f.alt, order: out.length });
    if (out.length >= max) break;
  }
  return out;
}

export function extractImageCandidates(html: string, base: string, max = 24): string[] {
  return extractImageCandidatesDetailed(html, base, max).map((d) => d.url);
}

/**
 * ★ 2026-09-06 사회적 증거(순수 · 텍스트 입력) — 리뷰 총수·평점·수상/1위 표기를 원문 문자열에서만 읽는다. 혜택 수치(%·원·쿠폰)가 아니라
 * 그 업체가 자기 홈에 공표한 실적이다(회의 수렴안 D4 · 코드가 채우는 숫자 카드의 재료). 없으면 null · 계산·추정 0.
 */
export function extractProofSignals(text: string): ProofSignals {
  const t = String(text || '').replace(/\s+/g, ' ');
  let reviewTotal: number | null = null;
  for (const m of t.matchAll(/(\d{1,3}(?:,\d{3})+|\d{3,8})\s*(?:개|건)\s*의?\s*(?:리얼\s*|실제\s*|생생\s*)?(?:리뷰|후기|상품\s*평)/g)) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n >= 100 && (reviewTotal === null || n > reviewTotal)) reviewTotal = n;
  }
  if (reviewTotal === null) {
    for (const m of t.matchAll(/(?:리뷰|후기)\s*\(?\s*(\d{1,3}(?:,\d{3})+|\d{3,8})\s*\)?/g)) {
      const n = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(n) && n >= 100 && (reviewTotal === null || n > reviewTotal)) reviewTotal = n;
    }
  }
  let rating: number | null = null;
  const r1 = t.match(/(?:평점|별점|만족도)\s*[:：]?\s*([1-5]\.\d)/) || t.match(/★\s*([1-5]\.\d)/);
  if (r1) rating = Number(r1[1]);
  else {
    // 카드 반복형 "4.9 (20,389)" — 두 번 이상 나온 값만(단독 1회는 상품 하나의 평점일 뿐)
    const freq = new Map<string, number>();
    for (const m of t.matchAll(/(?:^|[^\d.])([1-5]\.\d)\s*\(\s*\d{1,3}(?:,\d{3})*\s*\)/g)) freq.set(m[1], (freq.get(m[1]) || 0) + 1);
    let best: [string, number] | null = null;
    for (const e of freq) if (!best || e[1] > best[1]) best = e;
    if (best && best[1] >= 2) rating = Number(best[0]);
  }
  const rk = t.match(/((?:\d{1,2}\s*년\s*(?:연속|간)?\s*)?(?:누적\s*)?(?:판매|매출)\s*[_ ]?1\s*위(?:\s*[가-힣A-Za-z]{1,12})?)/)
    || t.match(/([가-힣A-Za-z0-9 ]{2,24}\s*(?:어워즈|AWARDS?|Awards?)\s*(?:위너|WINNER|Winner|수상|대상))/)
    || t.match(/(\d{1,2}\s*관왕)/);
  const rankLabel = rk ? rk[1].replace(/\s+/g, ' ').trim().slice(0, 40) : null;
  return { reviewTotal, rating, rankLabel };
}

/** 홈 HTML의 상품형 링크(같은 호스트)만 골라낸다(순수). 상세 1홉 수집의 입력. */
export function discoverProductLinks(html: string, base: string, max = 10): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let host: string;
  try { host = new URL(base).hostname; } catch { return []; }
  const re = /<a\b[^>]*href=["']([^"'#?]+(?:\?[^"']*)?)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && out.length < max) {
    const u = absolutizeAssetUrl(m[1], base);
    if (!u) continue;
    try { if (new URL(u).hostname !== host) continue; } catch { continue; }
    let dec = u;
    try { dec = decodeURIComponent(u); } catch { /* 그대로 */ }
    const pathOk = /\/(product|products|goods|item|items|prd|prod|detail|shop\/detail|goods\/view|shop\/goodsView|p)\/?[A-Za-z0-9_\-]*\d/i.test(u)
      || /\/product\/[^\s"'/]+\/\d{2,}\//i.test(dec)
      || /(goodsNo|prdNo|productId|goods_no|product_no|goodsCd|itemId|prodId|pid|goodsId|itemNo)=\w*\d/i.test(u);
    if (!pathOk) continue;
    const key = u.replace(/#.*$/, '').replace(/[?&](utm_[^&]+|ref=[^&]+|display_group=[^&]+)/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(u);
  }
  return out;
}

/** 앵커 텍스트 키워드 → 같은 호스트 링크(CTA 딥링크 · 순수). 로그인·장바구니류 제외. */
export function findLinkByText(html: string, base: string, keywords: string[], exclude: readonly string[] = []): string | null {
  let host = '';
  try { host = new URL(base).hostname; } catch { return null; }
  const re = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const text = stripTags(m[2]).toLowerCase();
    if (!text || text.length > 60) continue;
    if (!keywords.some((k) => text.includes(k.toLowerCase()))) continue;
    const u = absolutizeAssetUrl(m[1], base);
    if (!u) continue;
    try { if (new URL(u).hostname !== host) continue; } catch { continue; }
    if (/\/(login|join|cart|mypage|member)/i.test(u)) continue;
    if (exclude.includes(u)) continue; // ★ 2026-09-23 이미 고른 링크는 건너뛴다(기본값 = 옛 동작)
    return u;
  }
  return null;
}

/**
 * ★ 2026-09-23 제휴·문의 **페이지 링크**(순수 · 같은 호스트 · 최대 3) — 담당자 주소를 사람이 찾아 옮겨 적는 출발점(불변 44).
 *   ⛔ 페이지 주소만 돌려준다. 페이지 안의 이메일 주소를 읽지 않는다(정보통신망법 제50조의2 · 주소는 사람이 넣은 값만).
 *   순서 = 제휴·입점 → 광고·비즈니스 → 일반 문의(고객센터일 수 있다).
 */
export function findContactPageLinks(html: string, base: string, max = 3): string[] {
  const groups: string[][] = [
    ['제휴', '입점', '파트너', 'partnership', 'partner'],
    ['광고 문의', '비즈니스', 'business', 'b2b'],
    ['문의', 'contact'],
  ];
  const out: string[] = [];
  for (const g of groups) {
    const u = findLinkByText(html, base, g, out);
    if (u) out.push(u);
    if (out.length >= max) break;
  }
  return out;
}

/** CTA 버튼 라벨에서 딥링크로 이을 키워드(라벨에 포함되면 그 키워드 링크를 찾는다) */
export const OUTREACH_CTA_KEYWORDS: readonly string[] = ['쿠폰', '기획전', '룩북', '앱', '이벤트', '랭킹', '신상', '컬렉션', '베스트', '세일', '혜택', '멤버십'];

/** 홈 HTML에서 CTA 키워드별 딥링크 표(순수). 크롤 단계가 계산해 brand_profile에 남긴다(HTML은 저장하지 않으므로). */
export function buildCtaLinkMap(html: string, base: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of OUTREACH_CTA_KEYWORDS) {
    const u = findLinkByText(html, base, [k]);
    if (u) out[k] = u;
  }
  return out;
}

/** 법정 표기(사업자·통신판매·대표·주소·CS) 원문 추출(순수). 2개 이상 잡혀야 표기로 인정. */
export function extractLegal(text: string): { legal: string | null; csPhone: string | null } {
  const t = String(text || '').replace(/\s+/g, ' ');
  const parts: string[] = [];
  const grab = (re: RegExp, label: string) => { const m = t.match(re); if (m) parts.push(label + ' ' + m[1].trim()); };
  grab(/(?:상호|회사명|법인명)\s*[:：]?\s*((?:\(주\)|주식회사|㈜)?\s?[가-힣A-Za-z0-9&.\- ]{2,30}?)(?=\s*(?:\||·|대표|사업자|주소|$))/, '상호');
  grab(/대표(?:이사|자)?\s*[:：]?\s*([가-힣]{2,4})/, '대표');
  grab(/사업자\s*등록\s*번호\s*[:：]?\s*(\d{3}-\d{2}-\d{5})/, '사업자등록번호');
  grab(/통신판매업?\s*신고(?:번호)?\s*[:：]?\s*((?:제\s*)?\d{4}-[가-힣]+-\d{3,5}(?:호)?)/, '통신판매업신고');
  grab(/주소\s*[:：]?\s*((?:\(\d{5}\)\s*)?(?:서울|경기|인천|부산|대구|대전|광주|울산|세종|강원|충북|충남|전북|전남|경북|경남|제주)[^|·]{5,60}?)(?=\s*(?:\||·|사업자|대표|통신|호스팅|이메일|$))/, '주소');
  const cs = t.match(/(?:고객센터|고객\s*상담|CS|문의|콜센터|대표번호)\s*[:：]?\s*((?:1\d{3}-\d{4})|(?:080-\d{3,4}-\d{4})|(?:0\d{1,2}-\d{3,4}-\d{4}))/) || t.match(/\b(1\d{3}-\d{4})\b/);
  return { legal: parts.length >= 2 ? parts.join(' | ') : null, csPhone: cs ? cs[1] : null };
}

function normalizeHex6(raw: string): string | null {
  const v = String(raw || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return ('#' + v.slice(1).split('').map((c) => c + c).join('')).toLowerCase();
  return null;
}

/** theme-color 메타 → 없으면 msapplication-TileColor(순수) : 6자리 hex로 정규화(3자리 확장). 그 외 null. */
export function parseThemeColorFromHtml(html: string): string | null {
  const pick = (name: string) => html.match(new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, 'i'))
    || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${name}["']`, 'i'));
  const m = pick('theme-color') || pick('msapplication-TileColor');
  return m ? normalizeHex6(m[1]) : null;
}

// ===== 브랜드 색 2차 원천 — 아이콘 PNG의 지배색(★ 0905(4) "전문가가 만든 느낌" · 색이 없으면 기본 토큰 보라가 나가 템플릿 티가 난다) =====
// ⛔ 로고 픽셀은 산출물에 쓰지 않는다(불변 11 · 상표). 여기서는 색 1개만 읽는다. PNG만(pngjs 순수 디코드 · favicon.ico·webp는 대상 밖).

/** 브랜드 색을 읽을 아이콘 후보(PNG만 · ≤3) — og:image가 PNG면 로고인 경우가 많다(이니스프리 실측) · apple-touch-icon · icon(png). */
export function extractBrandIconCandidates(html: string, base: string): string[] {
  const out: string[] = [];
  const push = (u: string | null | undefined) => {
    const a = u ? absolutizeAssetUrl(u, base) : null;
    if (a && /\.png(\?|$)/i.test(a) && !out.includes(a)) out.push(a);
  };
  const og = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i);
  push(og?.[1]);
  for (const m of html.matchAll(/<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*>/gi)) push(m[0].match(/href=["']([^"']+)["']/i)?.[1]);
  for (const m of html.matchAll(/<link[^>]+rel=["'](?:icon|shortcut icon)["'][^>]*>/gi)) {
    if (/image\/png|\.png/i.test(m[0])) push(m[0].match(/href=["']([^"']+)["']/i)?.[1]);
  }
  return out.slice(0, 3);
}

/**
 * PNG 픽셀에서 지배 채도색 1개(순수). 흰·검·회색·반투명은 뺀다. 색상 12° × 채도 2단 히스토그램의 최빈 빈 평균색.
 * 표본이 20픽셀 미만이면 null(무채색 로고 = 색 없음).
 */
export function dominantColorFromPng(buf: Buffer): string | null {
  const best = bestToneBin(sampleTones(buf));
  if (!best || best.n < 20) return null;
  const hex = (n: number) => Math.round(n / best.n).toString(16).padStart(2, '0');
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
}

interface ToneBin { n: number; r: number; g: number; b: number }
/** 표본 = 채도색 히스토그램 + 몸통(불투명이면서 바탕 흰빛이 아닌 칸) 수 · 몸통 밝기 합 */
interface ToneSample { bins: Map<number, ToneBin>; body: number; bodyV: number }

/** 색상(0 ~ 360) — 무채색 = 0 */
function hueOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/**
 * PNG 픽셀 표본(순수 · pngjs) — 지배색 읽기(dominantColorFromPng)와 제품 색감 읽기(productToneFromPng)가 같이 쓴다.
 * 히스토그램 = 색상 12° × 채도 2단(흰 · 검 · 회색 · 반투명 제외) · 몸통 = 불투명 칸 중 바탕 흰빛(밝기 > 0.94 · 채도 < 0.08)이 아닌 칸.
 */
function sampleTones(buf: Buffer): ToneSample | null {
  if (!buf || buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return null;
  // pngjs는 타입 정의가 없어 require로 읽는다(순수 디코드 · 네트워크 0)
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pngjs = require('pngjs') as { PNG: { sync: { read(b: Buffer): { width: number; height: number; data: Buffer } } } };
  let png: { width: number; height: number; data: Buffer };
  try { png = pngjs.PNG.sync.read(buf); } catch { return null; }
  const { width, height, data } = png;
  if (!width || !height || !data) return null;
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / 4000)));
  const bins = new Map<number, ToneBin>();
  let body = 0;
  let bodyV = 0;
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const v = max / 255;
      const s = max === 0 ? 0 : (max - min) / max;
      if (!(v > 0.94 && s < 0.08)) { body++; bodyV += v; }
      if (s < 0.3 || v < 0.15) continue;
      const key = Math.floor(hueOf(r, g, b) / 12) * 2 + (s > 0.6 ? 1 : 0);
      const e = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      e.n++; e.r += r; e.g += g; e.b += b;
      bins.set(key, e);
    }
  }
  return { bins, body, bodyV };
}

function bestToneBin(s: ToneSample | null): ToneBin | null {
  let best: ToneBin | null = null;
  if (s) for (const e of s.bins.values()) if (!best || e.n > best.n) best = e;
  return best;
}

// ===== ★1203 제안 페이지 포스터 = 제품 사진 색감에 가까운 틀(Harold 「이미지 색감을 고려해서 비슷한 색감의 어울리는 템플릿에 붙였으면」) =====

/** 색감 = 무채색인가 · 색상 · 밝기(0 ~ 1) */
export interface ColorTone { neutral: boolean; hue: number; value: number }
/** 몸통 중 채도색 칸이 이 비율 미만 = 무채색 제품(은색 · 흰 · 검정 튜브) */
export const PRODUCT_TONE_CHROMA_SHARE = 0.3;
/** 대표색 무채 판정 = (최대 − 최소) / 255 미만 */
const ACCENT_NEUTRAL_CHROMA = 0.08;

function toneOfRgb(r: number, g: number, b: number): ColorTone {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return { neutral: (max - min) / 255 < ACCENT_NEUTRAL_CHROMA, hue: hueOf(r, g, b), value: max / 255 };
}

/** 제품 사진(누끼 · 자른 사진 PNG)의 색감 · 읽지 못하면 null(호출부 = 색 없이 고르기) */
export function productToneFromPng(buf: Buffer): ColorTone | null {
  const s = sampleTones(buf);
  if (!s) return null;
  if (s.body < 20) return { neutral: true, hue: 0, value: 1 }; // 몸통이 거의 바탕 흰빛 = 흰 제품
  let chroma = 0;
  for (const e of s.bins.values()) chroma += e.n;
  const best = bestToneBin(s);
  if (!best || chroma / s.body < PRODUCT_TONE_CHROMA_SHARE) return { neutral: true, hue: 0, value: s.bodyV / s.body };
  return { ...toneOfRgb(best.r / best.n, best.g / best.n, best.b / best.n), neutral: false };
}

/** 사진 팔레트(★ 1206 §26-4 0-④ · 템플릿 판 바탕 = 사진 바탕색 · 글 · 띠 = 사진 주조색 단계 · 회사 주색은 행동 단추에만 = 여기 없음) */
export interface PhotoPalette { bg: string; ink: string; sub: string; soft: string; line: string }

function decodePng(buf: Buffer): { width: number; height: number; data: Buffer } | null {
  if (!buf || buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return null;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pngjs = require('pngjs') as { PNG: { sync: { read(b: Buffer): { width: number; height: number; data: Buffer } } } };
  try { const p = pngjs.PNG.sync.read(buf); return p.width && p.height && p.data ? p : null; } catch { return null; }
}
const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const rgbHex = (c: [number, number, number]) => `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`;
const mixRgb = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lumaOf = (c: [number, number, number]) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

/**
 * 사진(PNG) → 판 팔레트 · 바탕 = 가장자리 화소 평균 · 주조색 = 바탕과 먼 채도 화소 중 가장 많은 색상 칸 평균.
 * 글 = 바탕이 밝으면 주조색을 어둡게(검정 쪽 82%) · 어두우면 밝게 · 읽지 못하면 null(호출부 = 템플릿 기본 팔레트).
 */
export function photoPaletteFromPng(buf: Buffer): PhotoPalette | null {
  const png = decodePng(buf);
  if (!png) return null;
  const { width, height, data } = png;
  const px = (x: number, y: number): [number, number, number] | null => {
    const i = (y * width + x) * 4;
    return data[i + 3] < 128 ? null : [data[i], data[i + 1], data[i + 2]];
  };
  const edge: [number, number, number][] = [];
  const step = Math.max(1, Math.floor(Math.min(width, height) / 40));
  for (let x = 0; x < width; x += step) { const a = px(x, 0); const b = px(x, height - 1); if (a) edge.push(a); if (b) edge.push(b); }
  for (let y = 0; y < height; y += step) { const a = px(0, y); const b = px(width - 1, y); if (a) edge.push(a); if (b) edge.push(b); }
  const bg: [number, number, number] = edge.length
    ? [edge.reduce((s, c) => s + c[0], 0) / edge.length, edge.reduce((s, c) => s + c[1], 0) / edge.length, edge.reduce((s, c) => s + c[2], 0) / edge.length]
    : [255, 255, 255];
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / 4000)));
  for (let y = 0; y < height; y += stride) for (let x = 0; x < width; x += stride) {
    const c = px(x, y);
    if (!c) continue;
    const max = Math.max(...c), min = Math.min(...c);
    if ((max - min) / 255 < 0.15 || Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]) < 60) continue;
    const k = Math.floor(hueOf(c[0], c[1], c[2]) / 30);
    const e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += c[0]; e.g += c[1]; e.b += c[2];
    bins.set(k, e);
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const e of bins.values()) if (!best || e.n > best.n) best = e;
  const dom: [number, number, number] = best && best.n >= 8 ? [best.r / best.n, best.g / best.n, best.b / best.n] : (lumaOf(bg) > 0.5 ? [40, 40, 44] : [235, 235, 238]);
  const dark = lumaOf(bg) < 0.45;
  const ink = dark ? mixRgb(dom, [255, 255, 255], 0.88) : mixRgb(dom, [0, 0, 0], 0.82);
  return {
    bg: rgbHex(bg),
    ink: rgbHex(ink),
    sub: rgbHex(mixRgb(ink, bg, 0.32)),
    soft: rgbHex(mixRgb(bg, dom, dark ? 0.22 : 0.12)),
    line: rgbHex(mixRgb(bg, ink, 0.16)),
  };
}

/** 로고 바탕 판정(★ 1206 §26-4 J-4 · 귀퉁이 화소) = 투명 · 흰 · 그 밖 · 읽지 못하면 null */
export function logoBackdropFromPng(buf: Buffer): 'transparent' | 'white' | 'other' | null {
  const png = decodePng(buf);
  if (!png) return null;
  const { width, height, data } = png;
  const corners = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]].map(([x, y]) => (y * width + x) * 4);
  if (corners.filter((i) => data[i + 3] < 32).length >= 3) return 'transparent';
  if (corners.filter((i) => data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235).length >= 3) return 'white';
  return 'other';
}

/** 틀 대표색(#rrggbb) → 색감 · 꼴이 다르면 null */
export function accentTone(hex: string | null | undefined): ColorTone | null {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return toneOfRgb((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

/**
 * 제품 색감 ↔ 틀 대표색 거리(작을수록 가깝다 · 순수).
 * 색 있는 제품 = 색상 각도 차(0 ~ 180) + 밝기 차 × 40 · 무채 틀은 60 + 밝기 차 × 40(어느 색과도 무난한 다음 순위).
 * 무채 제품 = 무채 틀은 밝기 차 × 40 · 색 있는 틀은 100 뒤(채도 낮은 틀이 먼저).
 */
export function toneDistance(product: ColorTone, accent: ColorTone | null): number {
  if (!accent) return 999;
  const dv = Math.abs(product.value - accent.value) * 40;
  if (product.neutral) return accent.neutral ? dv : 100 + dv;
  if (accent.neutral) return 60 + dv;
  const dh = Math.abs(product.hue - accent.hue) % 360;
  return Math.min(dh, 360 - dh) + dv;
}

/** 로고로 쓰면 안 되는 이미지(흰 버전·로딩·푸터·제휴·앱 배지·SNS 아이콘) */
const LOGO_BAD_RE = /white|_wh\b|-wh\b|loading|footer|partner|payment|app-?store|google-?play|instagram|facebook|kakao|naver|youtube|badge|sprite/i;

/**
 * ★ 0905(5) 헤더 로고 후보(순수 · Harold 결재로 불변 11 개정 = 아웃리치 헤더에 한해 브랜드 로고 사본 허용).
 * 순서 = 헤더 영역 `<img … logo …>`(src·alt·class·id) → apple-touch-icon → og:image(PNG). 흰 버전·로딩·푸터·제휴·SNS 아이콘은 뺀다. ≤4.
 * 실물 판정(크기·비율·흰 로고)은 네트워크 층(collectOutreachMedia)이 받아 본 뒤 한다.
 */
export function extractLogoCandidates(html: string, base: string): string[] {
  const out: string[] = [];
  const push = (u: string | null | undefined) => { const a = u ? absolutizeAssetUrl(u, base) : null; if (a && !out.includes(a) && !LOGO_BAD_RE.test(a)) out.push(a); };
  const tags = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of tags.slice(0, 300)) {
    if (!/logo/i.test(tag) || LOGO_BAD_RE.test(tag)) continue;
    push(bestImgFromTag(tag, base));
  }
  for (const m of html.matchAll(/<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*>/gi)) push(m[0].match(/href=["']([^"']+)["']/i)?.[1]);
  const og = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i);
  if (og && /\.png(\?|$)/i.test(og[1])) push(og[1]);
  return out.slice(0, 4);
}

/**
 * ★ 2026-09-06 S3 알파 PNG 판정(순수) — 몰이 이미 누끼(투명 배경)로 준 상품 PNG(cfront `nuggi/*.png`)는 rembg(단일 워커 · 60초)를 거치지 않고 그대로 합성 재료로 쓴다.
 * 표본 픽셀의 alpha 가 하나라도 250 미만이면 true. PNG 가 아니거나 4MB 초과(디코드 비용)면 false(보수 = rembg 경로).
 */
export function pngHasAlpha(buf: Buffer): boolean {
  if (!buf || buf.length < 24 || buf.length > 4_000_000 || buf[0] !== 0x89 || buf[1] !== 0x50) return false;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pngjs = require('pngjs') as { PNG: { sync: { read(b: Buffer): { width: number; height: number; data: Buffer } } } };
  let png: { width: number; height: number; data: Buffer };
  try { png = pngjs.PNG.sync.read(buf); } catch { return false; }
  const { width, height, data } = png;
  if (!width || !height || !data) return false;
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / 20000)));
  for (let y = 0; y < height; y += stride) for (let x = 0; x < width; x += stride) {
    if (data[(y * width + x) * 4 + 3] < 250) return true;
  }
  return false;
}

/** 흰(밝은) 로고인가 — 불투명 픽셀의 평균 명도가 0.9 이상이면 흰 배경 헤더에서 안 보인다(커버낫 실측 `woman_loading_white`). PNG가 아니면 false. */
export function pngLooksWhite(buf: Buffer): boolean {
  if (!buf || buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return false;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pngjs = require('pngjs') as { PNG: { sync: { read(b: Buffer): { width: number; height: number; data: Buffer } } } };
  let png: { width: number; height: number; data: Buffer };
  try { png = pngjs.PNG.sync.read(buf); } catch { return false; }
  const { width, height, data } = png;
  if (!width || !height) return false;
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / 4000)));
  let n = 0, bright = 0;
  for (let y = 0; y < height; y += stride) for (let x = 0; x < width; x += stride) {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 128) continue;
    n++;
    if (Math.max(data[i], data[i + 1], data[i + 2]) / 255 >= 0.9) bright++;
  }
  return n >= 20 && bright / n >= 0.9;
}

export type BrandColorSource = 'meta' | 'icon' | null;

/**
 * 브랜드 색 해석(네트워크 층 · 가드 fetch 주입) — theme-color·TileColor → 아이콘 PNG 지배색 → ★ v3 헤더 로고 PNG 지배색(extraPngCandidates · 색 1개만 읽는다 · 로고 픽셀은 산출물에 쓰지 않는다 · 불변 11).
 * 실패 = null(제작이 무채색 주색). source는 근거 패널용.
 */
export async function resolveBrandColorGuarded(
  html: string, base: string, fetcher: GuardedImageFetcher, extraPngCandidates: readonly string[] = [],
): Promise<{ color: string | null; source: BrandColorSource }> {
  const meta = parseThemeColorFromHtml(html);
  if (meta) return { color: meta, source: 'meta' };
  const extras = extraPngCandidates.filter((u) => /\.png(\?|$)/i.test(u));
  for (const u of [...extractBrandIconCandidates(html, base), ...extras].filter((u, i, arr) => arr.indexOf(u) === i)) {
    try {
      const img = await fetcher(u);
      if (!img || img.buffer.length > 600_000) continue;
      const c = dominantColorFromPng(img.buffer);
      if (c) return { color: c, source: 'icon' };
    } catch { /* 다음 후보 */ }
  }
  return { color: null, source: null };
}

// ===== 이미지 헤더 실측(순수 · 외부 라이브러리 0) =====

/** JPEG·PNG·GIF·WebP 헤더에서 폭·높이만 읽는다. 모르는 형식 = null. */
export function readImageSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 24) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0x47 && b[1] === 0x49) return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') {
    const t = b.subarray(12, 16).toString();
    if (t === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (t === 'VP8L') { const x = b.readUInt32LE(21); return { width: (x & 0x3fff) + 1, height: ((x >> 14) & 0x3fff) + 1 }; }
    if (t === 'VP8X') return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1];
      if (mk === 0xd8 || mk === 0x01 || (mk >= 0xd0 && mk <= 0xd7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if ((mk >= 0xc0 && mk <= 0xc3) || (mk >= 0xc5 && mk <= 0xc7) || (mk >= 0xc9 && mk <= 0xcb) || (mk >= 0xcd && mk <= 0xcf)) {
        return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  }
  return null;
}

// ===== 상품 상세 페이지 파싱(순수) + 1홉 수집(가드 fetch) =====

function metaOf(h: string, p: string): string {
  return (h.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]+content=["']([^"']*)["']`, 'i'))?.[1]
    || h.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${p}["']`, 'i'))?.[1]
    || '').trim();
}

function numish(v: unknown): number | null {
  if (typeof v === 'number' && v > 0) return v;
  if (typeof v === 'string') { const n = Number(v.replace(/[^\d.]/g, '')); return n > 0 ? n : null; }
  return null;
}

/**
 * ★ 2026-09-09 본문 가격 = 라벨이 붙은 "N원"만(허용 목록 · B-0909-1 톤28 실측). 라벨 없는 "N원"은 배송·쿠폰·적립 문구라 가격이 아니다
 * ("15,000원 담으면 무료배송" · "40,000원 이상 주문 시 무료 배송" 이 판매가·정가로 읽혔다). 긴 라벨을 앞에(할인 가격 ⊃ 할인가).
 */
const PRICE_LABEL_SALE_RE = /(판매\s*가격|판매가|할인\s*가격|할인가|특가|회원가|SALE\s*PRICE|PRICE)\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d{4,7})\s*원/gi;
const PRICE_LABEL_ORIG_RE = /(권장\s*소비자가|소비자가|정상가|정가)\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d{4,7})\s*원/g;

function labeledPricesOf(text: string): { sale: number[]; orig: number[] } {
  const num = (s: string) => Number(s.replace(/,/g, ''));
  const inRange = (n: number) => n >= 1000 && n < 10_000_000;
  return {
    sale: Array.from(text.matchAll(PRICE_LABEL_SALE_RE)).map((m) => num(m[2])).filter(inRange),
    orig: Array.from(text.matchAll(PRICE_LABEL_ORIG_RE)).map((m) => num(m[2])).filter(inRange),
  };
}

/** schema.org 마이크로데이터 가격(구조화 증거) — content 속성 · 텍스트 둘 다 */
function itempropPriceOf(h: string): number | null {
  const m = h.match(/itemprop=["']price["'][^>]*\scontent=["']([\d.,]+)["']/i)
    || h.match(/\scontent=["']([\d.,]+)["'][^>]*itemprop=["']price["']/i)
    || h.match(/itemprop=["']price["'][^>]*>\s*([\d,]+(?:\.\d+)?)\s*</i);
  return m ? numish(m[1]) : null;
}

/**
 * 상세 페이지 HTML → 상품 1건(순수). 상품 페이지가 아니면 null.
 * ★ 2026-09-09 판정 = 증거 허용 목록(B-0909-1 톤28 실측 · FEATURE 불변 41):
 *   - 이름: og:title(또는 title). **og:site_name 과 같으면 상품명이 아니다**(톤28 상세 = 브랜드명 · 브랜드 SEO 이미지 · 가격 메타 0 인 껍데기).
 *   - 가격: 구조화(product:price:amount > 0 · ld+json offers · itemprop=price) → 없으면 **라벨 붙은 본문 가격만**(판매가·정가 …).
 *   - 상품 페이지 증거 = og:type product **또는** ld+json Product **또는** 0 보다 큰 구조화 가격 **또는** 라벨 가격. "가격 메타 키가 있다(값 0)"는 증거가 아니다.
 */
export function parseProductPage(html: string, finalUrl: string): OutreachProduct | null {
  const h = html;
  const name = decodeHtmlEntities(metaOf(h, 'og:title') || (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''))
    .replace(/\s+/g, ' ').replace(/\s*[|\-–:]\s*[^|\-–:]{1,30}$/, '').trim();
  const siteName = decodeHtmlEntities(metaOf(h, 'og:site_name')).replace(/\s+/g, ' ').trim();
  const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  if (!name || (siteName && squash(name) === squash(siteName))) return null;
  const image = absolutizeAssetUrl(metaOf(h, 'og:image') || metaOf(h, 'og:image:secure_url') || '', finalUrl);
  let price: number | null = numish(metaOf(h, 'product:price:amount') || metaOf(h, 'product:sale_price:amount') || metaOf(h, 'og:price:amount'));
  let orig: number | null = numish(metaOf(h, 'product:original_price:amount'));
  if (price === null) {
    const ld = Array.from(h.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi))
      .map((x) => { try { return JSON.parse(x[1]); } catch { return null; } }).filter(Boolean);
    const findOffer = (v: any, d = 0): number | null => {
      if (!v || d > 8) return null;
      if (Array.isArray(v)) { for (const x of v) { const r = findOffer(x, d + 1); if (r) return r; } return null; }
      if (typeof v === 'object') {
        if (v.offers) { const o = Array.isArray(v.offers) ? v.offers[0] : v.offers; const p = numish(o?.price || o?.lowPrice); if (p) return p; }
        for (const k of Object.keys(v)) { const r = findOffer(v[k], d + 1); if (r) return r; }
      }
      return null;
    };
    price = findOffer(ld);
  }
  if (price === null) price = itempropPriceOf(h);
  const structured = price !== null;
  let labeled = false;
  if (price === null) {
    const lp = labeledPricesOf(stripTags(h.slice(0, 200_000)));
    if (lp.sale.length || lp.orig.length) {
      labeled = true;
      const sale = lp.sale.length ? Math.min(...lp.sale) : null;
      const o = lp.orig.length ? Math.max(...lp.orig) : null;
      if (sale !== null) { price = sale; if (o !== null && o > sale) orig = o; } else { price = o; }
    }
  }
  const isProductType = /product/i.test(metaOf(h, 'og:type')) || /"@type"\s*:\s*"Product"/i.test(h);
  const hasEvidence = isProductType || structured || labeled;
  if (orig === null) {
    const t = stripTags(h.slice(0, 120_000));
    const om = t.match(/(정가|소비자가|정상가)\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d{4,7})\s*원/);
    if (om) { const v = Number(om[2].replace(/,/g, '')); if (price !== null && v > price) orig = v; }
  }
  if (!hasEvidence || !image || price === null || /온라인 스토어|공식몰|official/i.test(name) || isBadProductImage(image)) return null;
  return {
    name: cleanProductName(name).slice(0, 80),
    price: orig && orig > price ? orig : price,
    discount_price: orig && orig > price ? price : null,
    image_url: image,
    link_url: finalUrl,
  };
}

/** 상세 1홉(가드 fetch · 같은 호스트만). 다른 호스트로 리다이렉트되면 버린다(불변 18 개정). 실패 = null. */
export async function fetchProductPageGuarded(url: string, homeHost: string): Promise<OutreachProduct | null> {
  let page: { html: string; finalUrl: string } | null = null;
  try {
    const r = await fetchHtmlGuarded(url, OUTREACH_FETCH_OPTS);
    page = r ? { html: r.html, finalUrl: r.finalUrl } : null;
  } catch {
    page = null;
  }
  if (!page) return null;
  try { if (new URL(page.finalUrl).hostname !== homeHost) return null; } catch { return null; }
  return parseProductPage(page.html, page.finalUrl);
}

/**
 * 링크 목록에서 상품 want개까지 순차 수집(예의상 순차 · 식별자 중복 병합).
 * ★ v3 벽시계 예산(opts.deadlineMs) — 초과 = 그때까지 수집분으로 전진(실패 아님) · timedOut 으로 남긴다. 상세 페이지 HTML 에서 어워즈 조각도 함께 읽는다(네트워크 추가 0).
 */
export async function collectProductsFromLinks(links: string[], homeHost: string, want = 6, opts: { deadlineMs?: number } = {}): Promise<{ products: OutreachProduct[]; timedOut: boolean }> {
  const got: OutreachProduct[] = [];
  const keys = new Set<string>();
  const deadline = opts.deadlineMs ? Date.now() + opts.deadlineMs : null;
  let timedOut = false;
  for (const l of links) {
    if (got.length >= want) break;
    if (deadline !== null && Date.now() > deadline) { timedOut = true; break; }
    const p = await fetchProductPageDetailGuarded(l, homeHost);
    if (!p) continue;
    const k = productKey(p);
    if (keys.has(k)) continue;
    keys.add(k);
    got.push(p);
  }
  // ★ 2026-09-09 같은 이름·같은 이미지가 2개 이상이면 껍데기(링크만 다른 같은 페이지) → 전부 버린다(B-0909-1 · productKey 는 링크가 달라 6개를 통과시켰다)
  return { products: rejectShellDuplicates(got), timedOut };
}

/**
 * ★ 2026-09-09 껍데기 중복 거부(순수) — 상세 1홉 결과 중 이름·이미지가 같은 묶음(2개 이상)은 상품이 아니라 같은 페이지 껍데기라 **묶음째** 버린다.
 * 이름이 같아도 이미지가 다르면 남긴다(같은 이름의 용량 차이 상품). 순서 유지.
 */
export function rejectShellDuplicates(products: readonly OutreachProduct[]): OutreachProduct[] {
  const keyOf = (p: OutreachProduct) => `${String(p.name || '').replace(/\s+/g, '').toLowerCase()}|${String(p.image_url || '')}`;
  const counts = new Map<string, number>();
  for (const p of products) { const k = keyOf(p); counts.set(k, (counts.get(k) || 0) + 1); }
  return products.filter((p) => (counts.get(keyOf(p)) || 0) < 2);
}

/** 상세 1홉 + 어워즈(같은 HTML 재파싱 · 네트워크 0 추가) */
async function fetchProductPageDetailGuarded(url: string, homeHost: string): Promise<OutreachProduct | null> {
  let page: { html: string; finalUrl: string } | null = null;
  try {
    const r = await fetchHtmlGuarded(url, OUTREACH_FETCH_OPTS);
    page = r ? { html: r.html, finalUrl: r.finalUrl } : null;
  } catch {
    page = null;
  }
  if (!page) return null;
  try { if (new URL(page.finalUrl).hostname !== homeHost) return null; } catch { return null; }
  const p = parseProductPage(page.html, page.finalUrl);
  if (!p) return null;
  const awards = parseProductAwards(page.html);
  return awards.length ? { ...p, awards } : p;
}

/** ★ v3 어워즈·순위·인증 원문 조각(순수 · 화이트리스트 낱말이 든 40자 조각 · 최대 3 · 이미지 뱃지는 대상 밖) — 스포트라이트 카드의 tag 재료 */
// 인증·대상은 홀로 두면 "본인인증"·"대상 고객" 이 잡힌다(토니모리 실측) → 앞 문맥이 있을 때만
const AWARD_WORD_RE = /(어워즈|어워드|AWARDS?|Awards?|1\s*위|대상\s*(?:수상|선정)|수상|(?:피부과|더마|비건|저자극|안전성?|기능성|할랄|EWG|클린|무자극|친환경|유기농)\s*(?:테스트\s*)?(?:완료\s*)?인증|비건|WINNER|Winner|위너|베스트셀러|BEST\s*SELLER)/;
export function parseProductAwards(html: string): string[] {
  const t = stripTags(String(html || '').slice(0, 300_000));
  const out: string[] = [];
  const seen = new Set<string>();
  const re = new RegExp(AWARD_WORD_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) !== null && out.length < 3) {
    const start = Math.max(0, m.index - 20);
    const end = Math.min(t.length, m.index + m[0].length + 20);
    // 낱말 경계로 다듬은 40자 조각 · 숫자만·짧은 조각은 뺀다
    let piece = t.slice(start, end).trim();
    if (start > 0) piece = piece.replace(/^\S*\s/, '');
    if (end < t.length) piece = piece.replace(/\s\S*$/, '');
    piece = piece.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (piece.length < 4 || !/[가-힣A-Za-z]{2,}/.test(piece)) continue;
    const key = piece.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(piece);
  }
  return out;
}

// ===== 이미지 실측 + 사본 저장(호출부가 가드 fetch·저장 함수를 주입한다 = 이 파일은 저장소·SSRF 규약을 모른다) =====

export interface StoredImage {
  /** 우리 서버 공개 URL(절대) */
  url: string;
  width: number;
  height: number;
  bytes: number;
  /** 원 출처 URL(고지·근거용) */
  srcUrl: string;
  /** ★ 2026-09-06(2) 홈페이지가 배너에 쓴 문구(alt · 정리본) — 갤러리 캡션·설명 카드의 사실 원천. 없으면 캡션 없음 */
  alt?: string;
}

export type GuardedImageFetcher = (url: string) => Promise<{ buffer: Buffer; mime: string; ext: string } | null>;
export type ImageStorer = (buffer: Buffer, meta: { ext: string; mime: string; width: number; height: number }) => string | null;

/** 후보 1장을 받아 폭 게이트를 통과하면 사본을 저장하고 기록을 돌려준다. 미만·실패 = null. */
export async function measureAndStoreImage(
  url: string, minWidth: number, fetcher: GuardedImageFetcher, store: ImageStorer,
): Promise<StoredImage | null> {
  const img = await fetcher(url);
  if (!img || img.buffer.length < 2_000 || img.buffer.length > OUTREACH_MEDIA_MAX_BYTES) return null;
  const size = readImageSize(img.buffer);
  if (!size || size.width < minWidth) return null;
  const stored = store(img.buffer, { ext: img.ext, mime: img.mime, width: size.width, height: size.height });
  if (!stored) return null;
  return { url: stored, width: size.width, height: size.height, bytes: img.buffer.length, srcUrl: url };
}

/** ★ 0905(3) C3-2 갤러리 수집 벽시계 예산 — 후보 24개 순차 fetch가 느린 CDN에서 잡을 붙잡지 않게(초과 = 그때까지 통과분으로 진행 · 실패 아님) */
export const OUTREACH_GALLERY_DEADLINE_MS = 45_000;

export interface PickStoredImagesResult {
  images: StoredImage[];
  /** 실제로 받아 본 후보 수 */
  tried: number;
  /** 벽시계 예산에 걸려 남은 후보를 보지 못했는가 */
  timedOut: boolean;
}

/**
 * 후보 배열에서 실측 통과분만 · **문서(DOM) 순서 유지**(★0905(5) 홈 첫 배너가 히어로가 되게 · 면적 정렬 폐기) · 최대 n장.
 * 후보는 n*3까지만 시도(느린 CDN 방어 · 메뉴 아이콘이 앞에 몰린 사이트 대비)하고 deadlineMs(벽시계)를 넘기면 거기서 멈춘다. 시도 수·예산 초과는 stats로 돌려준다.
 */
export async function pickStoredImagesDetail(
  cands: string[], n: number, minWidth: number, fetcher: GuardedImageFetcher, store: ImageStorer,
  opts: { deadlineMs?: number; maxTries?: number } = {},
): Promise<PickStoredImagesResult> {
  const infos: StoredImage[] = [];
  const maxTries = opts.maxTries ?? n * 3;
  const deadline = Date.now() + (opts.deadlineMs ?? OUTREACH_GALLERY_DEADLINE_MS);
  let tried = 0;
  let timedOut = false;
  for (const c of cands) {
    if (infos.length >= n || tried >= maxTries) break;
    if (Date.now() > deadline) { timedOut = true; break; }
    tried++;
    const i = await measureAndStoreImage(c, minWidth, fetcher, store);
    if (i) infos.push(i);
  }
  return { images: infos.slice(0, n), tried, timedOut };
}

export async function pickStoredImages(
  cands: string[], n: number, minWidth: number, fetcher: GuardedImageFetcher, store: ImageStorer,
): Promise<StoredImage[]> {
  return (await pickStoredImagesDetail(cands, n, minWidth, fetcher, store)).images;
}
