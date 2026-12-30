/**
 * dm-viewer.ts — 모바일 DM 공개 뷰어 HTML 렌더러
 *
 * D119: 슬라이드 기반 (pages[])
 * D125: 섹션 기반 세로 스크롤 (sections[]) 추가 — layout_mode로 분기
 *
 * 인라인 HTML/CSS/JS로 서버사이드 렌더링.
 * 이미지: base64 인라인 (외부 CDN 의존 최소화).
 * 폰트: Pretendard CDN + 시스템 폰트 fallback 체인.
 */
import { inlineImage, publicImageUrl, youtubeEmbedUrl } from './dm-viewer-utils';
import { renderSections, COUNTDOWN_SCRIPT, escapeHtml, safeUrl, safeColor, DM_TAB_PILL, dmDdayText } from './dm-section-renderer';
import { renderDmTokensCss, renderDmBaseCss, renderDmDesign3Css, renderDmVariantCss } from './dm-tokens';
// ★ 2026-07-16 자가 호스팅 웹폰트 — 발행 서체를 우리 서버 @font-face로 로드(구글 CDN 미로드 궁서 폴백 정정)
import { selfHostPreloadUrls } from '../design-core/fonts';
// ★ 2026-06-25 (P1) 아트디렉션 — 뷰어 :root 변수 주입 + 섹션 ctx 동봉(신규 treatment에만 영향, classic 불변).
import { normalizeArtDirection, artDirectionToCssVars } from './dm-art-direction';
import { resolveSections } from './dm-variable-resolver';
import { prepareFieldMappings } from '../messageUtils';
import type { Section } from './dm-section-registry';
import type { DmBrandKit } from './dm-tokens';
import { expandSlidePagesForSwipe, isSwipeImagePage, slideFillClassOf } from './dm-slides-expand';
// ★ 2026-09-15 카탈로그 보기(PC 책 펼침) — 게이트·og 메타·viewport·CSS/HTML/스크립트 조각. 조건 밖 DM 출력은 바이트 동일.
import { isCatalogDm, isCatalogEnabled, catalogFirstImageUrl, CATALOG_VIEWPORT_META, renderCatalogOgMeta, renderCatalogCss, renderCatalogHtml, renderCatalogScript, renderCatalogMobileGridButton } from './dm-viewer-catalog';
// ★ 2026-09-16 장 넘김 효과(settings.effect · 밀어내기 기본 = 미삽입 = 현행 바이트 동일)
import { effectOf, effectBodyClass, renderEffectCss, renderEffectScript } from './dm-effect';
import { isClockLook, isSwipeSection, SWIPE_SCRIPT } from './dm-template-looks';
import { applyRecoOrder } from './dm-reco-order';   // ★ 2026-11-14 C133 F2 ① 받는 분마다 관심 상품을 앞에

export { inlineImage, youtubeEmbedUrl };

// ────────────────── 헤더 템플릿 4종 ──────────────────

// ★ 2026-09-26 한줄로 V2 R1-41 — 머리말·꼬리말·옛 슬라이드는 저장 값을 그대로 HTML에 넣었다(저장형 스크립트).
//   새 섹션 렌더러와 같은 CT로 감싼다: 글자 = escapeHtml · 링크 = safeUrl(http·https·tel·mailto만) · 색 = safeColor · 이미지 주소 = escapeHtml.
function renderHeader(template: string, data: any, rawStoreName: string): string {
  const d = data || {};
  const storeName = escapeHtml(rawStoreName || '');
  switch (template) {
    case 'banner':
      return ''; // 풀 배너는 첫 페이지 이미지가 대체하므로 헤더 없음
    case 'countdown':
      const ddayText = dmDdayText(d.eventDate);   // ★ 2026-10-25 원장 #81 — 렌더러와 같은 한국 날짜 셈
      return `<div style="background:linear-gradient(135deg,#667eea 0%,#764ba2 100%);color:#fff;padding:24px 20px;text-align:center">
        <div style="font-size:36px;font-weight:900;letter-spacing:2px">${ddayText}</div>
        ${d.eventTitle ? `<div style="font-size:14px;opacity:0.9;margin-top:8px;font-weight:500">${escapeHtml(d.eventTitle)}</div>` : ''}
        <div style="font-size:12px;opacity:0.6;margin-top:4px">${storeName || ''}</div>
      </div>`;
    case 'coupon':
      return `<div style="background:linear-gradient(135deg,#f093fb 0%,#f5576c 100%);color:#fff;padding:24px 20px;text-align:center">
        ${d.discount ? `<div style="font-size:16px;font-weight:700;margin-bottom:6px">${escapeHtml(d.discount)}</div>` : ''}
        ${d.couponCode ? `<div style="background:rgba(255,255,255,0.25);display:inline-block;padding:8px 24px;border-radius:8px;font-size:20px;font-weight:900;letter-spacing:3px;font-family:monospace">${escapeHtml(d.couponCode)}</div>` : ''}
        <div style="font-size:11px;opacity:0.7;margin-top:8px">${storeName || ''}</div>
      </div>`;
    default: // 'logo'
      return `<div style="background:#fff;padding:16px 20px;border-bottom:2px solid #f0f0f0;display:flex;align-items:center;justify-content:space-between">
        <div style="display:flex;align-items:center;gap:10px">
          ${d.logoUrl ? `<img src="${escapeHtml(d.logoUrl)}" style="height:32px;border-radius:6px" alt="">` : ''}
          <div style="font-size:16px;font-weight:700;color:#222">${storeName || ''}</div>
        </div>
        ${d.phone ? `<a href="${safeUrl(`tel:${d.phone}`)}" style="font-size:13px;color:#666;text-decoration:none">${escapeHtml(d.phone)}</a>` : ''}
      </div>`;
  }
}

// ────────────────── 푸터 템플릿 4종 ──────────────────

function renderFooter(template: string, data: any, rawStoreName: string): string {
  const d = data || {};
  const storeName = escapeHtml(rawStoreName || '');
  switch (template) {
    case 'cta':
      const ctaColor = safeColor(d.ctaColor, '#4f46e5');
      return `<div style="padding:20px;text-align:center;border-top:1px solid #eee">
        ${d.ctaUrl ? `<a href="${safeUrl(d.ctaUrl)}" style="display:inline-block;background:${ctaColor};color:#fff;padding:14px 48px;border-radius:12px;font-size:16px;font-weight:700;text-decoration:none;letter-spacing:0.5px" target="_blank">${escapeHtml(d.ctaText || '자세히 보기')}</a>` :
        `<div style="background:${ctaColor};color:#fff;padding:14px 48px;border-radius:12px;font-size:16px;font-weight:700;display:inline-block">${escapeHtml(d.ctaText || '자세히 보기')}</div>`}
      </div>`;
    case 'social':
      return `<div style="background:#f8f8f8;padding:20px;text-align:center;border-top:1px solid #eee">
        <div style="font-size:12px;color:#999;margin-bottom:10px">${storeName || ''}</div>
        <div style="display:flex;justify-content:center;gap:20px">
          ${d.instagram ? `<a href="${safeUrl(d.instagram)}" style="font-size:13px;color:#e1306c;font-weight:500" target="_blank">Instagram</a>` : ''}
          ${d.youtube ? `<a href="${safeUrl(d.youtube)}" style="font-size:13px;color:#ff0000;font-weight:500" target="_blank">YouTube</a>` : ''}
          ${d.kakao ? `<a href="${safeUrl(d.kakao)}" style="font-size:13px;color:#371d1e;font-weight:500" target="_blank">카카오</a>` : ''}
        </div>
      </div>`;
    case 'promo':
      return `<div style="background:linear-gradient(135deg,#ffecd2 0%,#fcb69f 100%);padding:24px 20px;text-align:center;border-top:1px solid #eee">
        ${d.promoDesc ? `<div style="font-size:14px;font-weight:600;color:#333;margin-bottom:8px">${escapeHtml(d.promoDesc)}</div>` : ''}
        ${d.promoCode ? `<div style="background:#fff;display:inline-block;padding:8px 24px;border-radius:8px;font-size:18px;font-weight:900;letter-spacing:2px;font-family:monospace;color:#e74c3c;border:2px dashed #e74c3c">${escapeHtml(d.promoCode)}</div>` : ''}
        ${d.promoUrl ? `<div style="margin-top:12px"><a href="${safeUrl(d.promoUrl)}" style="font-size:13px;color:#e74c3c;font-weight:600;text-decoration:underline" target="_blank">지금 사용하기 →</a></div>` : ''}
      </div>`;
    default: // 'cs'
      return `<div style="background:#f8f8f8;padding:20px;text-align:center;border-top:1px solid #eee">
        ${d.website ? `<a href="${safeUrl(d.website)}" style="font-size:12px;color:#2563eb;text-decoration:none" target="_blank">${escapeHtml(String(d.website).replace(/^https?:\/\//, ''))}</a>` : ''}
        ${d.phone ? `<div style="font-size:12px;color:#888;margin-top:4px">고객센터 ${escapeHtml(d.phone)}</div>` : ''}
        ${d.email ? `<div style="font-size:12px;color:#888;margin-top:2px">${escapeHtml(d.email)}</div>` : ''}
        <div style="font-size:11px;color:#bbb;margin-top:8px">&copy; ${storeName || ''}</div>
      </div>`;
  }
}

// ────────────────── 레거시 슬라이드 뷰어 (D119 기본형 하위호환) ──────────────────

function renderLegacySlidesHtml(dm: any, trackApiBase: string): string {
  const pages: any[] = Array.isArray(dm.pages) ? dm.pages : (typeof dm.pages === 'string' ? JSON.parse(dm.pages) : []);
  const headerData = typeof dm.header_data === 'string' ? JSON.parse(dm.header_data) : (dm.header_data || {});
  const footerData = typeof dm.footer_data === 'string' ? JSON.parse(dm.footer_data) : (dm.footer_data || {});
  const storeName = dm.store_name || '';   // 머리말·꼬리말·<title>에서 escapeHtml로 감싼다
  const title = dm.title || '모바일 DM';
  const totalPages = pages.length;

  const slidesHtml = pages.sort((a: any, b: any) => (a.order || 0) - (b.order || 0)).map((p: any, i: number) => {
    const imgSrc = p.imageUrl ? escapeHtml(publicImageUrl(p.imageUrl)) : '';
    // iframe·video 주소는 링크와 같은 규칙(javascript: 등 차단) — embed 형태 그대로 들어온 값도 거른다
    const embedRaw = p.videoUrl ? youtubeEmbedUrl(p.videoUrl) : null;
    const embedUrl = embedRaw ? safeUrl(embedRaw) : null;
    const layout = p.layout || 'full-image';

    // text-card 레이아웃
    if (layout === 'text-card') {
      return `<div class="dm-slide" data-page="${i + 1}">
        <div style="min-height:400px;background:${safeColor(p.bgColor, '#1a1a2e')};color:${safeColor(p.textColor, '#fff')};display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 24px;text-align:center">
          ${p.heading ? `<div style="font-size:24px;font-weight:800;line-height:1.4">${escapeHtml(p.heading)}</div>` : ''}
          ${p.caption ? `<div style="font-size:14px;opacity:0.8;margin-top:12px;line-height:1.6">${escapeHtml(p.caption)}</div>` : ''}
        </div>
      </div>`;
    }

    // cta-card 레이아웃
    if (layout === 'cta-card') {
      return `<div class="dm-slide" data-page="${i + 1}">
        ${imgSrc ? `<img src="${imgSrc}" alt="" style="width:100%;display:block;object-fit:cover">` : ''}
        ${p.caption ? `<div style="padding:12px 16px;font-size:14px;color:#333;line-height:1.6">${escapeHtml(p.caption)}</div>` : ''}
        ${p.ctaUrl ? `<div style="padding:8px 16px 16px;text-align:center">
          <a href="${safeUrl(p.ctaUrl)}" target="_blank" style="display:inline-block;background:#4f46e5;color:#fff;padding:14px 48px;border-radius:12px;font-size:15px;font-weight:700;text-decoration:none">${escapeHtml(p.ctaText || '자세히 보기')}</a>
        </div>` : (p.ctaText ? `<div style="padding:8px 16px 16px;text-align:center">
          <div style="display:inline-block;background:#4f46e5;color:#fff;padding:14px 48px;border-radius:12px;font-size:15px;font-weight:700">${escapeHtml(p.ctaText)}</div>
        </div>` : '')}
      </div>`;
    }

    // full-image / video (기본)
    return `<div class="dm-slide" data-page="${i + 1}">
      ${imgSrc ? `<img src="${imgSrc}" alt="" style="width:100%;display:block;object-fit:cover">` : ''}
      ${embedUrl ? `<div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;margin:${imgSrc ? '12px 0 0' : '0'}">
        <iframe src="${embedUrl}" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0" allowfullscreen></iframe>
      </div>` : ''}
      ${(p.videoUrl && !embedUrl) ? `<video src="${safeUrl(p.videoUrl)}" controls playsinline style="width:100%;display:block;margin-top:${imgSrc ? '12px' : '0'}"></video>` : ''}
      ${p.caption ? `<div style="padding:12px 16px;font-size:14px;color:#333;line-height:1.6">${escapeHtml(p.caption)}</div>` : ''}
    </div>`;
  }).join('');

  const dotsHtml = pages.map((_: any, i: number) =>
    `<span class="dot${i === 0 ? ' active' : ''}" data-idx="${i}"></span>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">
<title>${escapeHtml(`${storeName} - ${title}`)}</title>
<style>
@import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css');
@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;800&display=swap');
*{margin:0;padding:0;box-sizing:border-box}
/* ★ 2026-07-14 제작 폰트≠출력 폰트: 편집기는 Pretendard로 그리는데 뷰어는 Pretendard 미로드+body에 Noto Sans KR 하드코딩이라 폴백으로 떨어져 서체가 달랐다. 위 CDN으로 Pretendard 실로딩 + 편집기(dm-builder.css --dm-font-primary)와 동일 스택으로 통일. */
body{font-family:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,system-ui,Roboto,"Helvetica Neue","Segoe UI","Apple SD Gothic Neo","Noto Sans KR",sans-serif;background:#fff;overflow-x:hidden;-webkit-text-size-adjust:100%}
#dm-wrap{max-width:480px;margin:0 auto;min-height:100vh;background:#fff;position:relative}
#dm-slider-wrap{overflow:hidden;position:relative;touch-action:pan-y}
#dm-slider{display:flex;transition:transform 0.3s ease-out;will-change:transform}
.dm-slide{min-width:100%;flex-shrink:0}
.dm-slide img{max-width:100%;height:auto}
#dm-dots{text-align:center;padding:12px 0}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#ddd;margin:0 4px;transition:all 0.2s}
.dot.active{background:#333;width:20px;border-radius:4px}
#dm-nav{display:flex;justify-content:space-between;position:absolute;top:50%;left:0;right:0;transform:translateY(-50%);pointer-events:none;padding:0 8px}
.nav-btn{pointer-events:auto;width:36px;height:36px;border-radius:50%;background:rgba(0,0,0,0.25);color:#fff;border:none;font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background 0.2s}
.nav-btn:hover{background:rgba(0,0,0,0.5)}
.nav-btn:disabled{opacity:0;pointer-events:none}
#page-counter{position:absolute;top:12px;right:12px;background:rgba(0,0,0,0.5);color:#fff;font-size:12px;padding:4px 10px;border-radius:12px;z-index:5}
</style>
</head>
<body>
<div id="dm-wrap">
  ${renderHeader(dm.header_template || 'default', headerData, storeName)}

  <div id="dm-slider-wrap">
    <div id="page-counter">1 / ${totalPages}</div>
    <div id="dm-slider">${slidesHtml}</div>
    ${totalPages > 1 ? `<div id="dm-nav">
      <button class="nav-btn" id="prev-btn" disabled>&lsaquo;</button>
      <button class="nav-btn" id="next-btn">&rsaquo;</button>
    </div>` : ''}
  </div>

  ${totalPages > 1 ? `<div id="dm-dots">${dotsHtml}</div>` : ''}

  ${renderFooter(dm.footer_template || 'default', footerData, storeName)}
</div>

<script>
(function(){
  var slider = document.getElementById('dm-slider');
  var wrap = document.getElementById('dm-slider-wrap');
  var dots = document.querySelectorAll('.dot');
  var counter = document.getElementById('page-counter');
  var prevBtn = document.getElementById('prev-btn');
  var nextBtn = document.getElementById('next-btn');
  var total = ${totalPages};
  var current = 0;
  var startX = 0, diffX = 0, dragging = false;
  var CODE = 'dm-${escapeHtml(dm.short_code || '')}';
  var TRACK_URL = '${trackApiBase}';
  var QS = new URLSearchParams(location.search);
  var PHONE = QS.get('p') || '';
  var RTOKEN = QS.get('r') || '';
  var SRC = QS.get('src') || '';
  var ANON_KEY = 'dm_anon_' + CODE;
  var anonId = '';
  try {
    anonId = localStorage.getItem(ANON_KEY) || '';
    if (!anonId) { anonId = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem(ANON_KEY, anonId); }
  } catch (e) {}
  var pageReachedMax = 1;
  var pendingDur = 0, durTotal = 0;

  function goTo(idx) {
    if (idx < 0 || idx >= total) return;
    current = idx;
    slider.style.transform = 'translateX(-' + (current * 100) + '%)';
    for (var i = 0; i < dots.length; i++) dots[i].classList.toggle('active', i === current);
    if (counter) counter.textContent = (current + 1) + ' / ' + total;
    if (prevBtn) prevBtn.disabled = current === 0;
    if (nextBtn) nextBtn.disabled = current === total - 1;
    track(current + 1);
  }

  // 비콘 = 체류 증가분 전송(전송 성공 시 리셋: 서버 합산). 토큰(r) 동봉 = 수신자 매칭.
  function track(pageNum, isInit) {
    if (!CODE) return;
    if (pageNum > pageReachedMax) pageReachedMax = pageNum;
    var body = JSON.stringify({
      r: RTOKEN, phone: PHONE, anon: anonId, src: SRC, init: isInit ? 1 : 0,
      page_reached: pageReachedMax, total_pages: total,
      duration: pendingDur,
      max_scroll_pct: total > 0 ? Math.min(100, Math.round((pageReachedMax / total) * 100)) : 0
    });
    var ok = false;
    if (navigator.sendBeacon) {
      try { ok = navigator.sendBeacon(TRACK_URL + '/' + CODE + '/track', new Blob([body], {type:'application/json'})); } catch (e) { ok = false; }
    }
    if (!ok) {
      fetch(TRACK_URL + '/' + CODE + '/track', { method:'POST', headers:{'Content-Type':'application/json'}, body: body, keepalive: true }).catch(function(){});
      ok = true;
    }
    if (ok) pendingDur = 0;
  }

  // 터치 스와이프
  if (wrap) {
    wrap.addEventListener('touchstart', function(e) {
      startX = e.touches[0].clientX; diffX = 0; dragging = true;
      slider.style.transition = 'none';
    }, {passive:true});
    wrap.addEventListener('touchmove', function(e) {
      if (!dragging) return;
      diffX = e.touches[0].clientX - startX;
      var offset = -(current * wrap.offsetWidth) + diffX;
      slider.style.transform = 'translateX(' + offset + 'px)';
    }, {passive:true});
    wrap.addEventListener('touchend', function() {
      dragging = false;
      slider.style.transition = 'transform 0.3s ease-out';
      if (Math.abs(diffX) > 50) {
        if (diffX < 0 && current < total - 1) goTo(current + 1);
        else if (diffX > 0 && current > 0) goTo(current - 1);
        else goTo(current);
      } else {
        goTo(current);
      }
    });
  }

  // 버튼 내비게이션
  if (prevBtn) prevBtn.addEventListener('click', function() { goTo(current - 1); });
  if (nextBtn) nextBtn.addEventListener('click', function() { goTo(current + 1); });

  // 체류 1초 tick: 화면이 보이는 동안만, 세션 30분 상한
  setInterval(function(){
    if (document.visibilityState === 'visible' && durTotal < 1800) { pendingDur++; durTotal++; }
  }, 1000);

  // 이탈 내구성: 모바일 beforeunload 미발화 대비 3중 안전망 + 15초 하트비트
  document.addEventListener('visibilitychange', function(){ if (document.visibilityState === 'hidden') track(current + 1, false); });
  window.addEventListener('pagehide', function(){ track(current + 1, false); });
  window.addEventListener('beforeunload', function() { track(current + 1, false); });
  setInterval(function(){ if (pendingDur > 0) track(current + 1, false); }, 15000);

  // 초기 추적 (조회수 +1)
  track(1, true);
})();
</script>
</body>
</html>`;
}

// ────────────────── 섹션/페이지 기반 뷰어 (D125~D128) ──────────────────

function parseSections(raw: any): Section[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw as Section[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as Section[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** D128 페이지 계층 타입 (뷰어 내부용) */
type DmPageGroup = { id: string; name?: string; sections: Section[] };

/** dm.pages / dm.sections 양쪽 지원하여 DmPageGroup[] 반환 */
function parsePages(dm: any): DmPageGroup[] {
  let raw = dm.pages;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; } }
  // D128 new 구조 (배열 원소에 sections 필드 존재)
  if (Array.isArray(raw) && raw.length > 0 && raw[0] && Array.isArray(raw[0].sections)) {
    return raw.map((p: any, i: number): DmPageGroup => ({
      id: p.id || `p-${i}`,
      name: p.name,
      sections: Array.isArray(p.sections) ? p.sections : [],
    }));
  }
  // D125~D127 legacy: sections 컬럼을 단일 페이지로 감싸기
  const secs = parseSections(dm.sections);
  if (secs.length > 0) return [{ id: 'p-legacy', sections: secs }];
  return [];
}

function parseBrandKit(raw: any): DmBrandKit | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) as DmBrandKit; } catch { return undefined; }
  }
  if (typeof raw === 'object') return raw as DmBrandKit;
  return undefined;
}

type SectionsLayoutMode = 'scroll' | 'slides';

function renderPagesHtml(
  dm: any,
  trackApiBase: string,
  resolvedPages?: DmPageGroup[],
  mode: SectionsLayoutMode = 'scroll',
): string {
  const pages: DmPageGroup[] = resolvedPages || parsePages(dm);
  const brandKit: DmBrandKit | undefined = parseBrandKit(dm.brand_kit);
  const storeName = dm.store_name || '';
  const title = dm.title || '모바일 DM';
  const shortCode = dm.short_code || '';

  const allSections: Section[] = pages.flatMap((p) => p.sections);
  const hasCountdown = allSections.some((s) => s.type === 'countdown' || isClockLook(s));
  const hasSwipe = allSections.some(isSwipeSection); // ★ C220 밀어서 참여
  const totalPages = pages.length;
  // ★ 2026-09-15 카탈로그 보기 게이트 — **고른 DM만**(settings.catalog · Harold 정정 : 자동 아님) AND slides AND 펼친 뒤 전 장이 이미지 무대 · 2장 이상(isCatalogDm). 조건 밖 = 아래 삽입 전부 빈 문자열.
  const catalog = mode === 'slides' && isCatalogEnabled(dm) && isCatalogDm(pages as any);
  // ★ 2026-09-16 장 넘김 효과 — 고른 DM만(flip·fade). 미지정·slide = null → 아래 삽입 전부 빈 문자열(현행 경로 그대로)
  const fx = effectOf(dm, mode, totalPages);

  // ★ 2026-07-13 디자인 3.0 — brand_kit.art_direction 영속분 실주입(옛 Task 7 완결).
  //   미설정 DM = tone 기반 정규화 기본값... 이 아니라 중립 기본과 동일 출력을 위해 raw 없으면 null 정규화(기존 발행물 무변화).
  const dmHasFit = allSections.some((s: any) => s?.fit === 'grow');
  const adRaw = (brandKit as any)?.art_direction || null;
  const artDirection = adRaw ? normalizeArtDirection(adRaw, '', brandKit?.tone) : normalizeArtDirection(null, '');
  const pagesHtml = pages.map((page, i) => {
    const secHtml = renderSections(page.sections, {
      brandKit,
      storeName,
      trackApiBase,
      shortCode,
      isPreview: !!resolvedPages,
      artDirection,
    });
    // ★ 2026-09-14 (박성용 접수) 슬라이드 모드에서 이미지 1장짜리 장 = 무대(dm-page--stage). 판정 = dm-slides-expand 순수 함수.
    const stage = mode === 'slides' && isSwipeImagePage(page as any);
    // ★ 2026-10-17 템플릿 캠페인 장 채움 — fit 섹션이 있는 DM 의 슬라이드만(그 밖 = 클래스 0 · 현행 출력 그대로)
    const fill = mode === 'slides' && !stage ? slideFillClassOf(page as any, dmHasFit) : null;
    return `<section class="dm-page${stage ? ' dm-page--stage' : ''}${fill === 'fill' ? ' dm-page--fill' : fill === 'center' ? ' dm-page--fill dm-page--center' : ''}" data-page-idx="${i}" data-page-id="${escapeHtml(page.id)}">${secHtml}</section>`;
  }).join('');

  const tokensCss = renderDmTokensCss(brandKit);
  const baseCss = renderDmBaseCss();

  // 모드별 뷰어 CSS (페이지 단위 스냅/슬라이드, 페이지 내부는 세로 스크롤)
  const modeCss = (() => {
    if (mode === 'slides') {
      return `
html,body{height:100%;margin:0;overflow:hidden;touch-action:pan-y}
/* ★ 2026-09-14 재오픈 정정: 높이 기준을 100vh 에서 실제 보이는 높이(--dm-vh · 스크립트가 innerHeight 로 갱신)로.
   100vh 는 모바일 브라우저 툴바를 포함한 큰 뷰포트라, 뷰어(height:100%)보다 장이 커져 아래가 잘렸다. 스크립트 전이면 100vh/100% 폴백. */
.dm-viewer{height:var(--dm-vh,100%);display:flex;flex-direction:row;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:none}
.dm-viewer::-webkit-scrollbar{display:none}
/* ★ 2026-09-14 (슬라이드 기능 개선) 장 폭 = 열 폭(100%). 옛 100vw 는 PC에서 430px 열 밖으로 넘쳐 스냅이 어긋났다. */
.dm-page{flex:0 0 100%;width:100%;height:var(--dm-vh,100vh);scroll-snap-align:start;scroll-snap-stop:always;overflow-y:auto;position:relative;-webkit-overflow-scrolling:touch}
.dm-page::-webkit-scrollbar{display:none}
/* 이미지 1장 장 = 무대: 상하 중앙·화면 맞춤(크롭 0)·장 안 스크롤 0. 갤러리 inline 스타일(폭 100%·grid)을 이겨야 해서 !important. 위 12px 여백 · 아래 56px = 띠(진행 막대·점·카운터) 자리. */
.dm-page--stage{display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:12px 0 56px}
.dm-page--stage .dm-section-wrap{width:100%;display:flex;justify-content:center}
.dm-page--stage .dm-gallery{padding:0!important;max-width:100%}
.dm-page--stage .dm-gal-grid{display:flex!important;flex-direction:column;align-items:center}
.dm-page--stage .dm-gal-grid img{width:auto!important;height:auto!important;max-width:100%;max-height:calc(var(--dm-vh,100vh) - 68px);object-fit:contain}
.dm-page--stage .dm-gal-caption{text-align:center}
${dmHasFit ? FILL_CSS : ''}/* 아래 띠(56px · 열 폭 안) = 진행 막대(현재/전체) + 점 스트립(5px · 가로 스크롤 · 활성 점 가운데) + 카운터. 이미지 위에 아무것도 얹지 않는다(제품 코드 글자를 가리던 우상단 카운터 폐기). */
.dm-page-dots{position:fixed;left:0;right:0;bottom:0;height:56px;max-width:var(--dm-mobile-max,430px);margin:0 auto;display:flex;align-items:center;justify-content:center;background:linear-gradient(to top,rgba(255,255,255,0.96) 70%,rgba(255,255,255,0));z-index:50}
.dm-page-bar{position:absolute;left:16px;right:16px;top:0;height:2px;background:rgba(0,0,0,0.08);border-radius:1px;overflow:hidden}
.dm-page-bar-in{height:100%;width:0;background:var(--dm-primary);transition:width 200ms}
.dm-page-dots-strip{max-width:calc(100% - 112px);overflow-x:auto;white-space:nowrap;scrollbar-width:none;padding:6px 0}
.dm-page-dots-strip::-webkit-scrollbar{display:none}
.dm-page-dots-in{display:inline-flex;gap:6px;vertical-align:middle}
.dm-page-dots .dot{flex:0 0 auto;width:5px;height:5px;border-radius:50%;background:rgba(0,0,0,0.22);transition:all 200ms;cursor:pointer}
.dm-page-dots .dot.active{background:var(--dm-primary);width:14px;border-radius:3px}
.dm-page-counter{position:absolute;right:12px;top:50%;transform:translateY(-50%);background:rgba(0,0,0,0.55);color:#fff;font-size:11px;line-height:1;padding:5px 9px;border-radius:12px}
/* PC 좌우 화살표 = 포인터 장치에서만. 모바일은 스와이프 그대로. */
.dm-page-nav{display:none;position:fixed;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:50%;background:rgba(0,0,0,0.35);color:#fff;font-size:22px;line-height:1;align-items:center;justify-content:center;cursor:pointer;z-index:60;border:0;transition:background .2s;user-select:none}
.dm-page-nav:hover{background:rgba(0,0,0,0.6)}
.dm-page-nav[disabled]{opacity:0.25;cursor:default}
.dm-page-nav[data-dm-page-nav="prev"]{left:max(8px, calc(50% - var(--dm-mobile-max,430px)/2 - 56px))}
.dm-page-nav[data-dm-page-nav="next"]{right:max(8px, calc(50% - var(--dm-mobile-max,430px)/2 - 56px))}
@media (hover:hover) and (pointer:fine){.dm-page-nav{display:flex}}
.dm-section-wrap{position:relative}
`;
    }
    // scroll: 페이지 구분선만
    return `
.dm-page{position:relative}
.dm-page + .dm-page{border-top:1px dashed var(--dm-neutral-200);margin-top:24px;padding-top:24px}
.dm-section-wrap{position:relative}
`;
  })();

  // ★ 2026-09-14 재오픈 정정 — 카운터는 이미지 위(우상단)가 아니라 아래 띠 안. 띠 = 진행 막대 + 점 스트립 + 카운터.
  const counterHtml =
    mode === 'slides' && totalPages > 0
      ? `<div class="dm-page-counter"><span id="dm-cur">1</span> / ${totalPages}</div>`
      : '';
  const dotsHtml =
    mode !== 'scroll' && totalPages > 0
      ? `<div class="dm-page-dots">${catalog ? renderCatalogMobileGridButton() : ''}<div class="dm-page-bar"><div class="dm-page-bar-in"></div></div><div class="dm-page-dots-strip"><div class="dm-page-dots-in">${pages.map((_, i) => `<span class="dot${i === 0 ? ' active' : ''}" data-idx="${i}"></span>`).join('')}</div></div>${counterHtml}</div>`
      : '';
  // ★ 2026-09-14 PC 좌우 화살표(포인터 장치에서만 CSS로 표시) — 스크립트가 배선. 2장 이상일 때만.
  const navHtml =
    mode === 'slides' && totalPages > 1
      ? `<button type="button" class="dm-page-nav" data-dm-page-nav="prev" aria-label="이전" disabled>&lsaquo;</button><button type="button" class="dm-page-nav" data-dm-page-nav="next" aria-label="다음">&rsaquo;</button>`
      : '';

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
${catalog ? CATALOG_VIEWPORT_META : '<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">'}
<meta name="format-detection" content="telephone=no">
<title>${escapeHtml(storeName ? `${storeName} - ${title}` : title)}</title>${catalog ? '\n' + renderCatalogOgMeta(storeName ? `${storeName} - ${title}` : title, catalogFirstImageUrl(pages as any)) : ''}
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/static/pretendard.css" onerror="this.remove()">
${(() => {
    // ★ 2026-07-16 자가 호스팅 — 브랜드킷 선택 서체(명조 등)를 우리 서버 @font-face(/api/dm/v/fonts.css)로 로드.
    //   구글 Fonts CDN 미로드 시 serif 제네릭(궁서)로 폴백되던 신고(박성용) 정정. 사용 서체만 preload.
    //   매칭 0건(기본 Pretendard DM) = 링크 미추가 = 기존 발행물과 동일(회귀 0).
    const serifHint = artDirection.headlineFont === 'serif' ? '"Noto Serif KR", serif' : undefined;
    // ★ 2026-07-21 브랜드 학습 통합 — 한글/영문 서체(font_ko·font_en) 프리로드 추가. 미설정 시 font_family 폴백(회귀 0).
    const preloads = selfHostPreloadUrls(`${trackApiBase}/fonts`, brandKit?.font_ko || brandKit?.font_family, brandKit?.font_en, brandKit?.font_display, serifHint);
    if (preloads.length === 0) return '';
    const preloadTags = preloads
      .map((u) => `<link rel="preload" as="font" type="font/woff2" href="${escapeHtml(u)}" crossorigin>`)
      .join('\n');
    return `${preloadTags}\n<link rel="stylesheet" href="${escapeHtml(trackApiBase)}/fonts.css">`;
  })()}
<style>
${tokensCss}
${artDirectionToCssVars(artDirection, brandKit?.font_display)}
${baseCss}
${renderDmDesign3Css()}
${renderDmVariantCss()}
.cd-unit{background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:var(--dm-sp-4) var(--dm-sp-3);min-width:76px}
.cd-num{font-size:34px;font-weight:800;font-family:var(--dm-font-display);font-variant-numeric:tabular-nums;letter-spacing:1px;color:var(--dm-cd-num,#fff);line-height:1.1}
.cd-lbl{font-size:11px;opacity:0.55;margin-top:6px;letter-spacing:2px}
${modeCss}${catalog ? renderCatalogCss() : ''}${renderEffectCss(fx)}
</style>
</head>
<body data-layout-mode="${mode}"${artDirection.accentMotif !== 'none' ? ` data-dm-motif="${artDirection.accentMotif}"` : ''}${artDirection.sectionDivider !== 'none' ? ` data-dm-divider="${artDirection.sectionDivider}"` : ''}${catalog ? ' data-dm-catalog="1"' : ''}${fx ? ` class="${effectBodyClass(fx).trim()}" data-dm-effect="${fx}"` : ''}>
<div class="dm-viewer">
${pagesHtml}
</div>
${artDirection.grain ? '<div class="dm-grain" aria-hidden="true"></div>' : ''}
${dotsHtml}
${navHtml}${catalog ? '\n' + renderCatalogHtml(totalPages) : ''}

<script>
(function(){
  var CODE = 'dm-${escapeHtml(shortCode)}';
  var TRACK_URL = '${escapeHtml(trackApiBase)}';
  var QS = new URLSearchParams(location.search);
  var PHONE = QS.get('p') || '';
  var RTOKEN = QS.get('r') || '';
  var SRC = QS.get('src') || '';
  var MODE = document.body.getAttribute('data-layout-mode') || 'scroll';
  var TOTAL_PAGES = ${totalPages};
  // 익명 ID: 토큰·phone 없는 열람(발행 주소 복사/전달 링크)의 행 중복 방지 키
  var ANON_KEY = 'dm_anon_' + CODE;
  var anonId = '';
  try {
    anonId = localStorage.getItem(ANON_KEY) || '';
    if (!anonId) { anonId = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem(ANON_KEY, anonId); }
  } catch (e) {}
  var pendingSections = {};
  var pendingDur = 0;
  var durTotal = 0;
  var maxScrollPct = 0;
  var pageReached = 1;
  var currentIdx = 0;
  var pageEls = Array.prototype.slice.call(document.querySelectorAll('.dm-page'));
  var sectionEls = Array.prototype.slice.call(document.querySelectorAll('.dm-section-wrap'));
  var dots = Array.prototype.slice.call(document.querySelectorAll('.dm-page-dots .dot'));
  var counter = document.getElementById('dm-cur');
  var navPrev = document.querySelector('[data-dm-page-nav="prev"]');
  var navNext = document.querySelector('[data-dm-page-nav="next"]');
  var barIn = null;
${mode === 'slides' ? `
  // ★ 2026-09-14 재오픈 정정: 장·이미지 높이 기준 = 실제 보이는 높이. 100vh 는 브라우저 툴바를 포함해 아래가 잘렸다(삼성 인터넷·크롬 모바일).
  //   innerHeight 는 툴바를 뺀 값이고 툴바가 접히면 resize 가 온다. 폭이 바뀌면(회전) 현재 장 위치도 다시 맞춘다.
  barIn = document.querySelector('.dm-page-bar-in');
  function setViewportHeight() {
    var h = window.innerHeight || document.documentElement.clientHeight || 0;
    if (h > 0) document.documentElement.style.setProperty('--dm-vh', Math.round(h) + 'px');
    var viewer = document.querySelector('.dm-viewer');
    if (viewer && viewer.clientWidth > 0) viewer.scrollLeft = currentIdx * viewer.clientWidth;
  }
  setViewportHeight();
  window.addEventListener('resize', setViewportHeight);
  window.addEventListener('orientationchange', setViewportHeight);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', setViewportHeight);
` : ''}

  function bumpSection(sid, field) {
    if (!sid) return;
    pendingSections[sid] = pendingSections[sid] || { views: 0, clicks: 0 };
    pendingSections[sid][field]++;
  }

  // ★ 2026-07-02(5) 요소 단위 클릭: 어떤 버튼/링크를 눌렀는지 라벨별 카운트 (섹션당 20개 상한)
  function bumpElement(sid, label) {
    if (!sid || !label) return;
    pendingSections[sid] = pendingSections[sid] || { views: 0, clicks: 0 };
    var els = pendingSections[sid].elements = pendingSections[sid].elements || {};
    if (els[label] === undefined && Object.keys(els).length >= 20) return;
    els[label] = (els[label] || 0) + 1;
  }

  function elementLabel(el) {
    if (!el) return '';
    var t = (el.textContent || '').trim().replace(/\\s+/g, ' ');
    if (!t && el.getAttribute) t = el.getAttribute('aria-label') || el.getAttribute('title') || '';
    return String(t).slice(0, 60);
  }

  function updateScrollPct() {
    if (MODE === 'slides') {
      var p = TOTAL_PAGES > 0 ? Math.round((pageReached / TOTAL_PAGES) * 100) : 0;
      if (p > maxScrollPct) maxScrollPct = p;
      return;
    }
    var doc = document.documentElement;
    var sh = Math.max(1, doc.scrollHeight || 1);
    var p2 = Math.min(100, Math.round(((window.scrollY || doc.scrollTop || 0) + window.innerHeight) / sh * 100));
    if (p2 > maxScrollPct) maxScrollPct = p2;
  }

  // 비콘 = 증가분 전송(체류·섹션). 전송 성공 시 증가분 리셋: 서버가 합산 병합.
  function sendTrack(isInit) {
    if (!CODE) return;
    updateScrollPct();
    var body = JSON.stringify({
      r: RTOKEN, phone: PHONE, anon: anonId, src: SRC, init: isInit ? 1 : 0,
      page_reached: pageReached, total_pages: TOTAL_PAGES || 1,
      duration: pendingDur, max_scroll_pct: maxScrollPct,
      section_interactions: pendingSections
    });
    var ok = false;
    if (navigator.sendBeacon) {
      try { ok = navigator.sendBeacon(TRACK_URL + '/' + CODE + '/track', new Blob([body], {type:'application/json'})); } catch (e) { ok = false; }
    }
    if (!ok) {
      fetch(TRACK_URL + '/' + CODE + '/track', { method:'POST', headers:{'Content-Type':'application/json'}, body: body, keepalive: true }).catch(function(){});
      ok = true;
    }
    if (ok) { pendingDur = 0; pendingSections = {}; }
  }

  function updateCurrent(idx) {
    if (idx < 0 || idx >= pageEls.length) return;
    currentIdx = idx;
    if (idx + 1 > pageReached) pageReached = idx + 1;
    updateScrollPct();
    dots.forEach(function(d, i){ d.classList.toggle('active', i === idx); });
    if (counter) counter.textContent = String(idx + 1);
    if (barIn) barIn.style.width = (TOTAL_PAGES > 0 ? Math.round(((idx + 1) / TOTAL_PAGES) * 100) : 0) + '%';
    // ★ 2026-09-14 활성 점을 스트립 가운데로(34장이어도 안 잘림) + 첫/끝 장에서 화살표 비활성
    var ad = dots[idx];
    if (ad && ad.scrollIntoView) { try { ad.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) {} }
    if (navPrev) navPrev.disabled = idx === 0;
    if (navNext) navNext.disabled = idx >= pageEls.length - 1;
  }

  // 장 이동 한 곳: 점 클릭·화살표·키보드가 같이 쓴다
  function goToPage(i) {
    if (!pageEls[i]) return;
${fx ? '    fxGo(i); return;\n' : ''}    if (MODE === 'slides') {
      var viewer = document.querySelector('.dm-viewer');
      if (viewer) viewer.scrollTo({ left: i * viewer.clientWidth, behavior: 'smooth' });
    } else {
      pageEls[i].scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // 페이지 단위 가시성 → 현재 페이지 추적 + dots/counter 갱신
  if ('IntersectionObserver' in window && pageEls.length > 0) {
${fx
    // ★ 2026-10-01 효과(책장 넘김·페이드) DM = 장을 한자리에 겹쳐 둔다 → 가시성으로는 지금 장을 알 수 없다.
    //   책장 넘김은 넘김이 끝나 앞 장 회전을 되돌리는 순간 앞 장이 "다시 보임"으로 잡혀 현재 장을 되돌렸다
    //   (다음을 눌러도 2쪽에서 멈추고 쪽 번호가 1에 고정 · 박성용 접수 cmunux3e4). 효과 DM 의 현재 장은 fxGo → updateCurrent 가 소유한다.
    //   효과가 없는 DM 은 아래 글자가 그대로 실린다(발행 HTML 무변경 · dm-effect 계약).
    ? ''
    : `    var pageObserver = new IntersectionObserver(function(entries){
      var best = null;
      entries.forEach(function(e){
        if (e.isIntersecting && (!best || e.intersectionRatio > best.intersectionRatio)) best = e;
      });
      if (best) {
        var idx = pageEls.indexOf(best.target);
        if (idx >= 0) updateCurrent(idx);
      }
    }, { threshold: [0.3, 0.6, 0.9] });
    pageEls.forEach(function(el){ pageObserver.observe(el); });
`}
    // 섹션 단위 뷰 카운트 (섹션별 성과)
    var sectionObserver = new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        if (e.isIntersecting) bumpSection(e.target.getAttribute('data-section-id'), 'views');
      });
    }, { threshold: 0.5 });
    sectionEls.forEach(function(el){ sectionObserver.observe(el); });
  }

  // ★ 2026-07-07(5) 섹션 스크롤 리빌: 화면 밖 섹션만 .dm-reveal 부여 후 진입 시 순차 등장 (인앱 2.0 톤).
  //   reduced-motion·IntersectionObserver 미지원·오류 = 부여 자체를 건너뛰어 전부 즉시 표시 (추적 로직 무접촉).
  try {
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduceMotion && 'IntersectionObserver' in window && sectionEls.length > 0) {
      var revealObserver = new IntersectionObserver(function(entries){
        entries.forEach(function(en){
          if (!en.isIntersecting) return;
          var el = en.target;
          var order = parseInt(el.getAttribute('data-reveal-i') || '0', 10);
          setTimeout(function(){ el.classList.add('dm-in'); }, Math.min((order % 4) * 70, 280));
          revealObserver.unobserve(el);
        });
      }, { threshold: 0.12 });
      sectionEls.forEach(function(el, i){
        var rct = el.getBoundingClientRect();
        if (rct.top < window.innerHeight * 0.92) return; // 첫 화면 요소 = 리빌 스킵(즉시 표시)
        el.classList.add('dm-reveal');
        el.setAttribute('data-reveal-i', String(i));
        revealObserver.observe(el);
      });
    }
  } catch (e) {}

  // dots 클릭 → 해당 페이지로 이동
  dots.forEach(function(d, i){
    d.addEventListener('click', function(){ goToPage(i); });
  });
  // ★ 2026-09-14 PC 화살표 + 키보드 ←/→ (슬라이드 모드만). 입력칸에 포커스가 있으면 키는 넘기지 않는다.
  if (navPrev) navPrev.addEventListener('click', function(){ goToPage(currentIdx - 1); });
  if (navNext) navNext.addEventListener('click', function(){ goToPage(currentIdx + 1); });
  if (MODE === 'slides') {
    document.addEventListener('keydown', function(e){
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
${catalog ? '      if (dmCatalogOn) return;\n' : ''}      if (e.key === 'ArrowRight') goToPage(currentIdx + 1);
      else if (e.key === 'ArrowLeft') goToPage(currentIdx - 1);
    });
  }
${catalog ? renderCatalogScript() : ''}${renderEffectScript(fx)}
  // 섹션 클릭 → 클릭 카운트 + 요소(버튼/링크/옵션/탭) 라벨 카운트.
  // 외부 링크/CTA는 클릭 즉시 이탈: 떠나기 전에 비콘으로 클릭 보존.
  document.addEventListener('click', function(e){
    var wrap = e.target.closest && e.target.closest('.dm-section-wrap');
    if (wrap) {
      var sid = wrap.getAttribute('data-section-id');
      bumpSection(sid, 'clicks');
      var target = e.target.closest && e.target.closest('a,button,[data-dm-poll-option],[data-dm-tab],[data-dm-slide-dot]');
      if (target) {
        var lbl = elementLabel(target);
        if (lbl) bumpElement(sid, lbl);
      }
    }
    var link = e.target.closest && e.target.closest('a');
    if (link) sendTrack(false);
  }, true);

  // 체류 1초 tick: 화면이 보이는 동안만, 세션 30분 상한
  setInterval(function(){
    if (document.visibilityState === 'visible' && durTotal < 1800) { pendingDur++; durTotal++; }
  }, 1000);
  // 스크롤 깊이 (250ms 스로틀)
  var scrollTick = false;
  window.addEventListener('scroll', function(){
    if (scrollTick) return;
    scrollTick = true;
    setTimeout(function(){ scrollTick = false; updateScrollPct(); }, 250);
  }, {passive:true});
  // 이탈 내구성: 모바일은 beforeunload 미발화가 잦아 3중 안전망 + 15초 하트비트
  document.addEventListener('visibilitychange', function(){ if (document.visibilityState === 'hidden') sendTrack(false); });
  window.addEventListener('pagehide', function(){ sendTrack(false); });
  window.addEventListener('beforeunload', function(){ sendTrack(false); });
  setInterval(function(){
    if (pendingDur > 0 || Object.keys(pendingSections).length > 0) sendTrack(false);
  }, 15000);
  // 진입 비콘 (조회수 +1)
  sendTrack(true);

  // ── 인터랙션 제출 (B 2026-06-14) — 룰렛 즉시추첨 / 폼 응모 / 투표. native dialog 0 (섹션 내 안내). ──
  // ⛔ 표식(dm-participation:begin~end) 사이는 dm-participation-viewer.test.ts가 떼어 가짜 DOM으로 실제 클릭 실행한다. 지우지 마라.
  /* dm-participation:begin */
  function submitInteraction(sectionId, sectionType, data) {
    return fetch(TRACK_URL + '/' + CODE + '/event-response', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section_id: sectionId, section_type: sectionType, data: data, anonymous_id: anonId, phone: PHONE, r: RTOKEN })
    }).then(function (r) { return r.json(); });
  }
  function wrapInfo(el) {
    var w = el.closest ? el.closest('.dm-section-wrap') : null;
    // ★ 2026-10-14 done = 회사가 적은 완료 문구(래퍼 data-success-text · 참여 8종 공통 · 미지정 = '')
    return w ? { id: w.getAttribute('data-section-id'), type: w.getAttribute('data-section-type'), done: w.getAttribute('data-success-text') || '' } : null;
  }
  // 완료 분기 전용: 회사 문구가 있으면 그 문구(append = 당첨·이미 참여처럼 기본 문구 뒤 둘째 줄), 없으면 기본 문구 그대로(바이트 불변).
  //   줄바꿈 보존(pre-line)은 회사 문구를 실제로 쓴 때만: 미지정 캠페인의 합성 문구·서버 오류 글자는 옛 모양 그대로. 꽝·검증·오류·마감 분기는 부르지 않는다.
  function showDone(box, info, text, ok, append) {
    var has = !!(info && info.done);
    showMsg(box, has ? (append ? text + '\\n' + info.done : info.done) : text, ok, has);
  }
  function showMsg(box, text, ok, pre) {
    var r = box.querySelector('[data-dm-result]');
    if (!r) return;
    r.style.display = 'block';
    r.style.marginTop = '10px';
    r.style.fontSize = '13px';
    r.style.fontWeight = '700';
    r.style.textAlign = 'center';
    r.style.color = ok ? '#059669' : '#dc2626';
    if (pre) r.style.whiteSpace = 'pre-line';
    r.textContent = text;
  }

  // 즉석 놀이(★ 1206 §26-4 C · 돌림판 · 긁기 · 선물상자 · 캡슐 = 같은 섹션 data-game): 서버가 먼저 정한 결과로 움직임만 → 결과
  function instantEnd(box, info, res) {
    var spin = res && res.result ? res.result : null;
    // ★ 2026-10-14 당첨에만 회사 완료 문구 둘째 줄(꽝·이미 참여 = 불변 · 꽝 손님에게 수령 안내는 거짓 약속)
    if (spin && spin.won) showDone(box, info, '🎉 ' + (spin.reward || spin.label || '') + ' 당첨!', true, true);
    else if (spin && spin.sold_out) showMsg(box, '준비한 경품이 모두 나갔어요.', false);
    else if (res && res.already) showMsg(box, '이미 참여하셨습니다.', false);
    else showMsg(box, '아쉽지만 다음 기회에!', false);
  }
  // 긁는 판: 결과를 받은 뒤에만 열린다(먼저 긁어 결과를 미리 보는 길 0) · 캔버스가 없으면 바로 결과
  function scratchOpen(box, done) {
    var cv = box.querySelector('[data-dm-scratch-cover]');
    var ctx = cv && cv.getContext ? cv.getContext('2d') : null;
    if (!ctx) { if (cv) cv.style.display = 'none'; done(); return; }
    var hint = box.querySelector('[data-dm-scratch-hint]');
    if (hint) hint.textContent = '손가락으로 판을 긁어 보세요';
    var down = false, ended = false;
    ctx.globalCompositeOperation = 'destination-out';
    function rub(e) {
      if (!down || ended) return;
      if (e.preventDefault) e.preventDefault();
      var r = cv.getBoundingClientRect();
      ctx.beginPath(); ctx.arc((e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height, 20, 0, 6.3); ctx.fill();
    }
    function check() {
      down = false;
      if (ended) return;
      var d = ctx.getImageData(0, 0, cv.width, cv.height).data, clear = 0, n = 0;
      for (var i = 3; i < d.length; i += 64) { n++; if (d[i] === 0) clear++; }
      if (n > 0 && clear / n > 0.45) { ended = true; cv.style.transition = 'opacity .4s'; cv.style.opacity = '0'; done(); }
    }
    cv.addEventListener('pointerdown', function (e) { down = true; rub(e); });
    cv.addEventListener('pointermove', rub);
    cv.addEventListener('pointerup', check);
    cv.addEventListener('pointerleave', check);
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-roulette]'), function (box) {
    var info = wrapInfo(box);
    var btns = box.querySelectorAll('[data-dm-spin]');
    var btn = btns[0];
    var wheel = box.querySelector('[data-dm-wheel]');
    if (!info || !btn) return;
    var game = box.getAttribute('data-game') || 'wheel';
    var segs = [];
    try { segs = JSON.parse(box.getAttribute('data-segments') || '[]'); } catch (e) {}
    if (game === 'scratch') {
      var cv0 = box.querySelector('[data-dm-scratch-cover]');
      var c0 = cv0 && cv0.getContext ? cv0.getContext('2d') : null;
      if (c0) { c0.fillStyle = '#c3c7cf'; c0.fillRect(0, 0, cv0.width, cv0.height); c0.fillStyle = '#5b616e'; c0.font = '700 17px sans-serif'; c0.textAlign = 'center'; c0.fillText('여기를 긁어요', cv0.width / 2, cv0.height / 2 + 6); }
    }
    function lock(on, keep) { Array.prototype.forEach.call(btns, function (b) { b.disabled = on; b.style.opacity = on && b !== keep ? '0.6' : '1'; }); }
    function play(picked) {
      if (btn.disabled) return;
      lock(true, game === 'gift' ? picked : null);
      var ang = 0, spinning = game === 'wheel';
      var iv = setInterval(function () { if (spinning && wheel) { ang += 40; wheel.style.transform = 'rotate(' + ang + 'deg)'; } }, 30);
      if (game !== 'wheel') box.setAttribute('data-playing', '1');
      submitInteraction(info.id, info.type, {}).then(function (res) {
        spinning = false; clearInterval(iv); box.removeAttribute('data-playing');
        // 거절(참여 자격 409 등) = 서버 문장 그대로 · 결과로 꾸미지 않는다
        if (!res || res.success === false) { lock(false); showMsg(box, (res && res.error) || '잠시 후 다시 시도해주세요.', false); return; }
        var spin = res.result || null;
        // ★ 2026-09-26 경품 칸뿐인 룰렛에 발송 링크로 확인되지 않은 참여자 = 돌리지 않고 안내만(경품 칸에 멈춘 뒤 꽝으로 보이는 혼란 없음)
        if (spin && spin.recipients_only) { showMsg(box, '문자 · 메일로 받은 링크로 참여하신 분만 경품에 응모할 수 있어요.', false); return; }
        if (game === 'wheel') {
          var idx = 0;
          if (spin && spin.segment_id) { for (var i = 0; i < segs.length; i++) { if (String(segs[i].id) === String(spin.segment_id)) { idx = i; break; } } }
          var per = segs.length > 0 ? 360 / segs.length : 360;
          var target = 360 * 4 + (360 - (idx * per + per / 2));
          if (wheel) { wheel.style.transition = 'transform 2.4s cubic-bezier(0.16,1,0.3,1)'; wheel.style.transform = 'rotate(' + target + 'deg)'; }
          setTimeout(function () { instantEnd(box, info, res); }, 2500);
          return;
        }
        var label = spin && spin.won ? (spin.reward || spin.label || '당첨') : (spin && spin.sold_out ? '모두 나갔어요' : '다음 기회에');
        var holder = game === 'gift' && picked ? picked : box;
        var out = holder.querySelector('[data-dm-reveal]');
        if (out) out.textContent = label;
        if (game === 'scratch') { scratchOpen(box, function () { instantEnd(box, info, res); }); return; }
        holder.setAttribute('data-open', '1');
        setTimeout(function () { instantEnd(box, info, res); }, 900);
      }).catch(function () { spinning = false; clearInterval(iv); box.removeAttribute('data-playing'); lock(false); showMsg(box, '잠시 후 다시 시도해주세요.', false); });
    }
    Array.prototype.forEach.call(btns, function (b) { b.addEventListener('click', function () { play(b); }); });
  });

  // 폼: 추첨 응모 / 이메일 수집 (동의·필수 검증 후 제출)
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-form]'), function (box) {
    var info = wrapInfo(box);
    var btn = box.querySelector('[data-dm-submit]');
    if (!info || !btn) return;
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      var data = {};
      var consentEl = box.querySelector('[data-consent]');
      if (consentEl && !consentEl.checked) { showMsg(box, '개인정보 수집·이용에 동의해주세요.', false); return; }
      if (consentEl) data.consent = true;
      Array.prototype.forEach.call(box.querySelectorAll('[data-field]'), function (inp) { data[inp.getAttribute('data-field')] = inp.value; });
      if (info.type === 'lucky_draw' && (!data.phone || !String(data.phone).trim())) { showMsg(box, '전화번호를 입력해주세요.', false); return; }
      var reqMiss = false;
      Array.prototype.forEach.call(box.querySelectorAll('[data-field][data-required="1"]'), function (inp) { if (!String(inp.value || '').trim()) reqMiss = true; });
      if (reqMiss) { showMsg(box, '필수 칸을 채워 주세요.', false); return; }
      if (info.type === 'email_capture' && (!data.email || !String(data.email).trim())) { showMsg(box, '이메일을 입력해주세요.', false); return; }
      btn.disabled = true; btn.style.opacity = '0.6';
      // ★ 2026-10-14 완료 문구 = 래퍼 마커(wrapInfo.done · 참여 8종 공통). 옛 0722 폼 속성 읽기는 지웠다.
      submitInteraction(info.id, info.type, data).then(function (res) {
        if (res && res.success) showDone(box, info, res.already ? '이미 참여하셨습니다.' : '참여가 완료되었습니다. 감사합니다!', true, !!res.already);
        else { btn.disabled = false; btn.style.opacity = '1'; showMsg(box, (res && res.error) || '잠시 후 다시 시도해주세요.', false); }
      }).catch(function () { btn.disabled = false; btn.style.opacity = '1'; showMsg(box, '잠시 후 다시 시도해주세요.', false); });
    });
  });

  // 투표: 옵션 클릭 → 제출. ★ 2026-07-21 allow_multiple(data-dm-poll-multi)이면 복수 선택 토글 후 [투표하기]로 일괄 제출.
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-poll]'), function (box) {
    var info = wrapInfo(box);
    if (!info) return;
    var opts = box.querySelectorAll('[data-dm-poll-option]');
    if (box.hasAttribute('data-dm-poll-multi')) {
      var selected = {};
      Array.prototype.forEach.call(opts, function (opt) {
        // ★ 2026-09-27 선택 전 인라인 색을 보관했다가 해제 때 되돌린다(옛: ''로 지워 원래 카드 배경·테두리까지 사라졌다)
        var origBg = opt.style.background, origBorder = opt.style.borderColor;
        opt.addEventListener('click', function () {
          if (box.getAttribute('data-voted') === '1') return;
          var id = opt.getAttribute('data-option-id');
          if (selected[id]) { delete selected[id]; opt.style.background = origBg; opt.style.borderColor = origBorder; }
          else { selected[id] = true; opt.style.background = '#ede9fe'; opt.style.borderColor = '#7c3aed'; }
        });
      });
      var submitBtn = box.querySelector('[data-dm-poll-submit]');
      if (submitBtn) submitBtn.addEventListener('click', function () {
        if (box.getAttribute('data-voted') === '1') { showDone(box, info, '이미 투표하셨습니다.', true, true); return; }
        var ids = Object.keys(selected);
        if (!ids.length) { showMsg(box, '항목을 선택해주세요.', false); return; }
        box.setAttribute('data-voted', '1');
        submitInteraction(info.id, info.type, { option_ids: ids }).then(function (res) {
          // ★ 2026-07-21 실패 응답(success:false)도 성공 처리하던 결함 정정: 거부 시 재시도 가능하게 data-voted 해제.
          if (!res || res.success === false) { box.removeAttribute('data-voted'); showMsg(box, '잠시 후 다시 시도해주세요.', false); return; }
          showDone(box, info, res.already ? '이미 투표하셨습니다.' : '투표해주셔서 감사합니다!', true, !!res.already);
        }).catch(function () { box.removeAttribute('data-voted'); showMsg(box, '잠시 후 다시 시도해주세요.', false); });
      });
    } else {
      Array.prototype.forEach.call(opts, function (opt) {
        opt.addEventListener('click', function () {
          if (box.getAttribute('data-voted') === '1') { showDone(box, info, '이미 투표하셨습니다.', true, true); return; }
          box.setAttribute('data-voted', '1');
          submitInteraction(info.id, info.type, { option_ids: [opt.getAttribute('data-option-id')] }).then(function (res) {
            // ★ 2026-07-21 실패 응답(success:false)도 성공 처리하던 결함 정정: 거부 시 재시도 가능하게 data-voted 해제.
            if (!res || res.success === false) { box.removeAttribute('data-voted'); showMsg(box, '잠시 후 다시 시도해주세요.', false); return; }
            showDone(box, info, res.already ? '이미 투표하셨습니다.' : '투표해주셔서 감사합니다!', true, !!res.already);
            opt.style.background = '#ede9fe'; opt.style.borderColor = '#7c3aed';
          }).catch(function () { box.removeAttribute('data-voted'); showMsg(box, '잠시 후 다시 시도해주세요.', false); });
        });
      });
    }
  });

  // ★ 2026-07-21 (설문 진행률 show_progress): 답변한 문항 수를 실시간 반영(입력·클릭마다 갱신).
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-survey-progress]'), function (prog) {
    var sbox = prog.closest ? prog.closest('[data-dm-survey]') : null;
    if (!sbox) return;
    var total = parseInt(prog.getAttribute('data-total') || '0', 10) || 0;
    var countEl = prog.querySelector('[data-dm-progress-count]');
    var barEl = prog.querySelector('[data-dm-progress-bar]');
    function updateProgress() {
      var answered = 0;
      Array.prototype.forEach.call(sbox.querySelectorAll('[data-dm-question]'), function (q) {
        var rating = q.querySelector('[data-dm-rating]');
        if (rating) { if (rating.getAttribute('data-value')) answered++; return; }
        if (q.querySelectorAll('input[type=radio]:checked, input[type=checkbox]:checked').length) { answered++; return; }
        var text = q.querySelector('input[type=text]');
        if (text && text.value.trim()) answered++;
      });
      if (countEl) countEl.textContent = String(answered);
      if (barEl) barEl.style.width = (total ? Math.round(answered / total * 100) : 0) + '%';
    }
    sbox.addEventListener('input', updateProgress);
    sbox.addEventListener('click', updateProgress); // 별점은 click으로 data-value 세팅
    updateProgress();
  });

  // ── ★ 2026-07-02(3) 발행물에서 죽어있던 섹션 동작 일괄 배선 ──

  // 탭 카드: 클릭 전환
  // ★2026-09-10 발행 렌더와 같은 알약 규칙으로 옮긴다.
  //   옛 코드는 07-02 이전 밑줄 탭 방식(밑줄 + 브랜드 기본색 글씨)이라 배경을 안 바꿔, 누른 탭은 회색 바탕에
  //   흰 글씨가 되고 검정 배경은 처음 탭에 남았다. 활성 색 = 발행 렌더가 탭 묶음에 실은 값 · 비활성 = DM_TAB_PILL.
  //   ⛔ 이 블록은 dm-tab-viewer-parity.test.ts가 표식 사이를 떼어 실제로 클릭 실행한다. 표식을 지우지 마라.
  /* dm-tab-switch:begin */
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-tabs]'), function (box) {
    var btns = box.querySelectorAll('[data-dm-tab]');
    var panels = box.querySelectorAll('[data-dm-tab-panel]');
    var onBg = box.getAttribute('data-dm-tab-on-bg') || '${DM_TAB_PILL.onBg}';
    var onFg = box.getAttribute('data-dm-tab-on-fg') || '${DM_TAB_PILL.onFg}';
    Array.prototype.forEach.call(btns, function (btn) {
      btn.addEventListener('click', function () {
        var i = btn.getAttribute('data-dm-tab');
        Array.prototype.forEach.call(btns, function (b) {
          var on = b.getAttribute('data-dm-tab') === i;
          b.style.background = on ? onBg : '${DM_TAB_PILL.offBg}';
          b.style.color = on ? onFg : '${DM_TAB_PILL.offFg}';
        });
        Array.prototype.forEach.call(panels, function (pn) {
          pn.style.display = pn.getAttribute('data-dm-tab-panel') === i ? 'block' : 'none';
        });
      });
    });
  });
  /* dm-tab-switch:end */

  // 슬라이드쇼: 자동 전환 + 인디케이터 클릭
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-slideshow]'), function (box) {
    var slides = box.querySelectorAll('[data-dm-slide]');
    if (slides.length < 2) return;
    var dotEls = box.querySelectorAll('[data-dm-slide-dot]');
    var cur = 0;
    function show(i) {
      cur = (i + slides.length) % slides.length;
      Array.prototype.forEach.call(slides, function (s, si) { s.style.display = si === cur ? 'block' : 'none'; });
      Array.prototype.forEach.call(dotEls, function (d, di) { d.style.background = di === cur ? 'var(--dm-primary)' : 'var(--dm-neutral-300)'; });
    }
    Array.prototype.forEach.call(dotEls, function (d, di) { d.addEventListener('click', function () { show(di); }); });
    var iv = parseInt(box.getAttribute('data-interval') || '4000', 10);
    if (!(iv >= 1500 && iv <= 60000)) iv = 4000;
    // ★ 2026-07-21 일시정지 버튼: 수신자가 탭하면 자동 전환 멈춤/재개. show_pause 설정이 종전엔 어디서도 소비 안 됨(고아).
    var paused = false;
    setInterval(function () { if (!paused && document.visibilityState === 'visible') show(cur + 1); }, iv);
    var pauseBtn = box.querySelector('[data-dm-slide-pause]');
    if (pauseBtn) {
      pauseBtn.addEventListener('click', function () {
        paused = !paused;
        pauseBtn.textContent = paused ? '▶' : '⏸'; // ▶ 재생 / ⏸ 일시정지
        pauseBtn.setAttribute('aria-label', paused ? '재생' : '일시정지');
      });
    }
  });

  // ★ 2026-07-21 상품 슬라이드 가로 스와이프 인디케이터: 스크롤 위치를 점에 반영 + 점 클릭 스크롤(자동 전환 없음).
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-pcarousel]'), function (row) {
    var wrap = row.parentElement;
    var dotBox = wrap ? wrap.querySelector('[data-dm-pc-dots]') : null;
    if (!dotBox) return;
    var dots = dotBox.querySelectorAll('[data-dm-pc-dot]');
    var cards = row.children;
    if (!dots.length || !cards.length) return;
    function activeIdx() {
      var rowLeft = row.getBoundingClientRect().left;
      var best = 0, bestD = Infinity;
      for (var i = 0; i < cards.length; i++) {
        var d = Math.abs(cards[i].getBoundingClientRect().left - rowLeft);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    }
    function paint() {
      var a = activeIdx();
      Array.prototype.forEach.call(dots, function (dot, di) {
        dot.style.background = di === a ? 'var(--dm-primary)' : 'var(--dm-neutral-300)';
      });
    }
    var raf = null;
    // ★ 2026-07-21 구형 임베디드 WebView 대비: requestAnimationFrame 미지원 시 setTimeout 폴백.
    var rafFn = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : function (cb) { return setTimeout(cb, 16); };
    row.addEventListener('scroll', function () {
      if (raf) return;
      raf = rafFn(function () { raf = null; paint(); });
    });
    Array.prototype.forEach.call(dots, function (dot, di) {
      dot.addEventListener('click', function () {
        if (!cards[di]) return;
        var delta = cards[di].getBoundingClientRect().left - row.getBoundingClientRect().left;
        var target = row.scrollLeft + delta;
        // scrollTo({options}) 미지원 WebView 대비: scrollLeft 직접 대입 폴백.
        if (row.scrollTo) { try { row.scrollTo({ left: target, behavior: 'smooth' }); } catch (e) { row.scrollLeft = target; } }
        else { row.scrollLeft = target; }
      });
    });
    paint();
  });

  // ★ 2026-07-21 (갤러리 확대 보기 enable_zoom): [data-dm-zoom] 이미지 탭 시 전체화면 오버레이(탭하면 닫힘). 링크 있는 이미지엔 미부여(링크 우선).
  var zoomImgs = document.querySelectorAll('[data-dm-zoom]');
  if (zoomImgs.length) {
    var zoomOverlay = document.createElement('div');
    zoomOverlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.9);z-index:99998;display:none;align-items:center;justify-content:center;cursor:zoom-out;padding:20px';
    var zoomImg = document.createElement('img');
    zoomImg.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;border-radius:8px';
    zoomOverlay.appendChild(zoomImg);
    zoomOverlay.addEventListener('click', function () { zoomOverlay.style.display = 'none'; });
    document.body.appendChild(zoomOverlay);
    Array.prototype.forEach.call(zoomImgs, function (img) {
      img.addEventListener('click', function () {
        zoomImg.src = img.getAttribute('data-dm-zoom');
        zoomOverlay.style.display = 'flex';
      });
    });
  }

  // 설문 별점: 클릭 선택
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-rating]'), function (r) {
    var stars = r.querySelectorAll('[data-dm-rate]');
    Array.prototype.forEach.call(stars, function (st) {
      st.addEventListener('click', function () {
        var v = parseInt(st.getAttribute('data-dm-rate') || '0', 10);
        r.setAttribute('data-value', String(v));
        Array.prototype.forEach.call(stars, function (s2, i2) { s2.style.color = i2 < v ? '#f59e0b' : 'var(--dm-neutral-300)'; });
      });
    });
  });

  // 설문: 답변 수집(라디오/체크박스/텍스트/별점) → 제출
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-survey]'), function (box) {
    var info = wrapInfo(box);
    var btn = box.querySelector('[data-dm-submit]');
    if (!info || !btn) return;
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      var answers = {};
      var missing = false;
      Array.prototype.forEach.call(box.querySelectorAll('[data-dm-question]'), function (qbox) {
        var required = qbox.getAttribute('data-required') === '1';
        var qid = null; var val = '';
        var rating = qbox.querySelector('[data-dm-rating]');
        if (rating) {
          qid = rating.getAttribute('data-dm-q');
          val = rating.getAttribute('data-value') || '';
        } else {
          var checks = qbox.querySelectorAll('input[type=radio]:checked, input[type=checkbox]:checked');
          if (checks.length > 0) {
            qid = checks[0].getAttribute('data-dm-q');
            var vals = [];
            Array.prototype.forEach.call(checks, function (c) { vals.push(c.value); });
            val = vals.join(', ');
          } else {
            var inp = qbox.querySelector('input[type=text][data-dm-q]');
            if (inp) { qid = inp.getAttribute('data-dm-q'); val = inp.value; }
            else { var anyQ = qbox.querySelector('[data-dm-q]'); qid = anyQ ? anyQ.getAttribute('data-dm-q') : null; }
          }
        }
        if (qid) answers['q_' + qid] = val || '';
        if (required && !(val && String(val).trim())) missing = true;
      });
      if (missing) { showMsg(box, '필수 질문에 답해주세요.', false); return; }
      btn.disabled = true; btn.style.opacity = '0.6';
      submitInteraction(info.id, info.type, answers).then(function (res) {
        if (res && res.success) showDone(box, info, res.already ? '이미 참여하셨습니다.' : '설문이 제출되었습니다. 감사합니다!', true, !!res.already);
        else { btn.disabled = false; btn.style.opacity = '1'; showMsg(box, (res && res.error) || '잠시 후 다시 시도해주세요.', false); }
      }).catch(function () { btn.disabled = false; btn.style.opacity = '1'; showMsg(box, '잠시 후 다시 시도해주세요.', false); });
    });
  });

  // 원클릭 참여: 즉시쿠폰 받기 / 선착순 참여 / 클릭 리워드 (1인 1회는 서버 dedup)
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-claim]'), function (btn) {
    var info = wrapInfo(btn);
    if (!info) return;
    var box = (btn.closest && btn.closest('.dm-section-wrap')) || document.body;
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      btn.disabled = true; btn.style.opacity = '0.6';
      submitInteraction(info.id, info.type, {}).then(function (res) {
        var pg = res && res.result && res.result.progress;
        var pgEl = pg ? box.querySelector('[data-dm-progress]') : null;
        if (pgEl) pgEl.textContent = '참여 ' + pg.joined + '회 · 목표 ' + pg.target + '회';
        if (res && res.success) showDone(box, info, res.already ? '이미 참여하셨습니다.' : (btn.getAttribute('data-claim-success') || '참여가 완료되었습니다!'), true, !!res.already);
        else { btn.disabled = false; btn.style.opacity = '1'; showMsg(box, (res && res.error) || '잠시 후 다시 시도해주세요.', false); }
      }).catch(function () { btn.disabled = false; btn.style.opacity = '1'; showMsg(box, '잠시 후 다시 시도해주세요.', false); });
    });
  });
  /* dm-participation:end */
})();
${hasCountdown ? COUNTDOWN_SCRIPT : ''}${hasSwipe ? SWIPE_SCRIPT : ''}
</script>
</body>
</html>`;
}

// ────────────────── 메인 디스패처 (layout_mode 분기) ──────────────────

/**
 * DM layout_mode별 분기:
 *   - scroll   : 페이지를 세로로 이어붙인 긴 스크롤 (scroll_snap 폐기분도 여기로 폴백 — 기존 데이터 보존)
 *   - slides   : 페이지 단위 가로 슬라이드 (페이지 내부는 세로 스크롤)
 *   - (legacy) : dm.pages[]가 D119 slides 구조일 때 폴백
 */
function resolvePagesMode(dm: any, pages: DmPageGroup[]): SectionsLayoutMode | null {
  if (pages.length === 0) return null;
  const m = dm.layout_mode;
  if (m === 'slides') return 'slides';
  return 'scroll';
}

/**
 * ★ 2026-10-17 템플릿 캠페인 장 채움 CSS — fit 섹션이 있는 DM 의 슬라이드에만 싣는다(옛 DM = 이 블록 0 · 출력 바이트 무변경).
 */
const FILL_CSS = `/* ★ 2026-10-17 템플릿 캠페인 장 채움: 장 = 세로 flex · 아래 56px(띠 자리) · grow 섹션이 남은 높이(최소 140px) · grow 없는 장 = 내용 가운데 + 꼬리말 아래.
   :has() 금지(옛 안드로이드 웹뷰). 섹션 인라인 높이(min-height px)는 grow 안에서만 푼다(옛 DM 은 클래스가 없어 무관). */
.dm-page--fill{display:flex;flex-direction:column;padding-bottom:56px;box-sizing:border-box}
.dm-page--fill>.dm-section-wrap{flex:0 0 auto}
.dm-page--fill>.dm-section-wrap[data-fit="grow"]{flex:1 1 0;min-height:140px;display:flex;flex-direction:column}
.dm-page--fill>.dm-section-wrap[data-fit="grow"]>.dm-section{flex:1 1 auto;display:flex;flex-direction:column;min-height:0!important}
.dm-page--fill [data-fit="grow"] .dm-hero{justify-content:center}
.dm-page--fill [data-fit="grow"] .dm-hero>div:last-child{flex:1 1 auto;min-height:0!important}
.dm-page--fill [data-fit="grow"][data-treatment="split"] .dm-hero>div:last-child{flex:0 0 auto}
.dm-page--fill [data-fit="grow"][data-treatment="split"] .dm-hero>img{flex:1 1 0;min-height:120px;height:auto;object-fit:contain!important;background:#fff}
.dm-page--fill [data-fit="grow"] .dm-pc-items{flex:1 1 auto;align-content:stretch;min-height:0}
.dm-page--fill [data-fit="grow"] .dm-pc-items>*{display:flex!important;flex-direction:column}
.dm-page--fill [data-fit="grow"] .dm-pc-items img{flex:1 1 0;height:auto!important;min-height:96px}
.dm-page--fill [data-fit="grow"] .dm-pc-items>*>div{flex:0 0 auto!important}
.dm-page--fill [data-fit="grow"][data-treatment="full_bleed"] .dm-hero>div:last-child{justify-content:flex-end!important;padding-bottom:40px!important}
.dm-page--center{background:var(--dm-bg);background:color-mix(in srgb, var(--dm-primary) 7%, var(--dm-bg))}
.dm-page--center>.dm-section-wrap[data-section-type="text_card"]>.dm-section,.dm-page--center>.dm-section-wrap[data-section-type="cta"]>.dm-section{background:transparent!important}
.dm-page--center>.dm-section-wrap:first-child{margin-top:auto}
.dm-page--center>.dm-section-wrap:last-child{margin-bottom:auto}
.dm-page--center>.dm-section-wrap[data-section-type="footer"]{margin-top:auto;margin-bottom:0}
`;

export function renderDmViewerHtml(dm: any, trackApiBase: string): string {
  const pages = parsePages(dm);
  const mode = resolvePagesMode(dm, pages);
  if (mode === null) return renderLegacySlidesHtml(dm, trackApiBase);
  // ★ 2026-06-23: 슬라이드 모드 — 갤러리/슬라이드쇼 이미지 N장을 각 1페이지로 펼쳐 가로 스와이프
  const renderPages = mode === 'slides' ? (expandSlidePagesForSwipe(pages as any) as DmPageGroup[]) : pages;
  return renderPagesHtml(dm, trackApiBase, renderPages, mode);
}

/**
 * 샘플 고객 데이터로 변수 치환 후 뷰어 HTML 렌더 (에디터 미리보기/검수용).
 * 페이지 단위로 섹션들을 치환 후 렌더.
 */
export async function renderDmViewerHtmlWithCustomer(
  dm: any,
  trackApiBase: string,
  customer: Record<string, any> | null,
  companyId: string,
): Promise<string> {
  const parsed = parsePages(dm);
  const mode = resolvePagesMode(dm, parsed);
  if (mode === null) return renderLegacySlidesHtml(dm, trackApiBase);
  // ★ 2026-06-23: 슬라이드 모드 — 이미지 N장을 각 1페이지로 펼친 뒤 변수 치환·렌더
  const pages = mode === 'slides' ? (expandSlidePagesForSwipe(parsed as any) as DmPageGroup[]) : parsed;
  const resolvedPages: DmPageGroup[] = [];
  // ★ 2026-09-28 한줄로 V2 R114 — 필드 매핑(DB 조회)은 열람 한 번에 한 번. 옛: 쪽 수만큼 다시 조회했다.
  const fieldMappings = await prepareFieldMappings(companyId);
  for (const p of pages) {
    const resolvedSecs = await resolveSections(p.sections, customer, companyId, fieldMappings);
    // ★ 2026-11-14 C133 F2 ① — 「받는 분마다 관심 상품을 앞에」를 켠 상품 묶음은 그 고객 기준으로 순서만 바꾼다(고객을 모르면 · 닫힌 회사면 저장 순서)
    resolvedPages.push({ id: p.id, name: p.name, sections: await applyRecoOrder(resolvedSecs, customer?.id ?? null, companyId) });
  }
  return renderPagesHtml(dm, trackApiBase, resolvedPages, mode);
}

// ────────────────── 만료/404 에러 페이지 ──────────────────

export function renderDmErrorHtml(message: string): string {
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>모바일 DM</title>
<style>body{font-family:'Noto Sans KR',sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f5f5f5;margin:0}
.msg{text-align:center;padding:40px;background:#fff;border-radius:16px;box-shadow:0 2px 12px rgba(0,0,0,0.08)}
.msg h2{font-size:18px;color:#333;margin-bottom:8px}.msg p{font-size:14px;color:#888}</style></head>
<body><div class="msg"><h2>😔</h2><p>${message}</p></div></body></html>`;
}
