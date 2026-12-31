// Team 한줄로 제안 페이지 목업 공통 — 실제 화면 위 조명 · 카메라 · 세로 영상 · 숫자 오름
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const W = 1440, H = 900; // 촬영 틀

// 줄바꿈 규칙: 문장 하나 = 한 덩어리(.sen) — 다음 문장이 앞 줄 끝에 걸치지 않고 통째로 내려간다
// 한 말은 갈라지지 않게 붙인다(줄 바꿀 수 없는 띄어쓰기): 꾸미는 한 글자(첫 시안 · 월 400만) · 앞말에 기대는 말(고칠 곳 · 받는 분 · 볼 수) · 금액(한 달 0원 · 50만 원)
// 그 밖에 갈라지면 어색한 말은 글 안에 &nbsp; 로 적는다 · 태그 안의 마침표는 문장 끝으로 보지 않는다 · 조각마다 태그 짝이 안 맞으면 나누지 않는다
const SEN_CUT = /([.!?])\s+(?=[^<>]*(?:<|$))/g;
const KEEP = [
  [/(?<=^|[\s>; ])(첫|새|월|한|두|세|매|각|총|풀|이번|지난|다음) (?=[^\s<])/g, '$1 '],
  [/(?<=[가-힣]) (?=(드리|드릴|드립|드려|주세요|줍니다|볼 |봅니다|보세요|보고 |둡니다|두세요|놓))/g, ' '],
  [/([^\s>]) (곳|분|수|것|만큼|때|줄|데)(?=[은는이가을를도에의로만까과와]|[\s.,<]|$)/g, '$1 $2'],
  [/ (?=\d[\d,]*만?[  ]?원)/g, ' '],
  [/(?<=[가-힣]) (?=\d+(개|명|회|장|편))/g, ' '],
  [/(\d)만 원/g, '$1만 원'],
];
const tagsPaired = (s) => (s.match(/<(?!\/|br\b|img\b)[a-z]/gi) || []).length === (s.match(/<\//g) || []).length;
function sen(html) {
  const s = KEEP.reduce((t, [re, to]) => t.replace(re, to), String(html));
  const parts = s.replace(SEN_CUT, '$1\u0000').split('\u0000');
  if (parts.length < 2 || !parts.every(tagsPaired)) return s;
  return parts.map((p) => `<span class="sen">${p}</span>`).join(' ');
}
// 정적 글 한 번에(이벤트를 붙이기 전에 부른다) — 문단 · 목록 · 그리고 글만 든 모든 요소(단추 · 카드 글 · 표지)
const textOnly = (el) => el.childNodes.length > 0 && [...el.childNodes].every((n) => n.nodeType === 3) && el.textContent.trim();
function senAll(root = document) {
  $$('body *', root).filter((el) => !el.closest('script, style') && (el.matches('p, li, figcaption') || textOnly(el)))
    .forEach((el) => { if (!el.dataset.sen) { el.innerHTML = sen(el.innerHTML); el.dataset.sen = '1'; } });
}

// 실제 화면 한 칸: shots = 그림 이름들 · 첫 그림을 보인다
function screen(el, shots) {
  el.classList.add('scr');
  el.innerHTML = `<div class="cam">${shots.map((s, i) => `<img src="shots/${s}.webp" alt="" data-s="${s}" class="${i ? 'off' : ''}" loading="eager">`).join('')}<div class="spot"></div></div><div class="tip"></div>`;
  const cam = $('.cam', el), spot = $('.spot', el), tip = $('.tip', el);
  const pct = (v, t) => `${(v / t) * 100}%`;
  let zoom = { s: 1, tx: 0, ty: 0 };
  return {
    show(name) { $$('img', cam).forEach((im) => im.classList.toggle('off', im.dataset.s !== name)); },
    // 조명 = [x, y, w, h](촬영 틀 기준 px)
    light(r, text) {
      if (!r) { spot.classList.remove('on'); tip.classList.remove('on'); return; }
      const [x, y, w, h] = r;
      Object.assign(spot.style, { left: pct(x, W), top: pct(y, H), width: pct(w, W), height: pct(h, H) });
      spot.classList.add('on');
      if (text) {
        tip.innerHTML = sen(text);
        // 말풍선 = 조명 아래(넘치면 위) · 카메라 배율을 따라 화면 좌표로
        const sx = (x * zoom.s) / W + zoom.tx, sy = ((y + h) * zoom.s) / H + zoom.ty;
        const below = sy < 0.82;
        tip.style.left = `${Math.min(Math.max(sx * 100, 2), 70)}%`;
        tip.style.top = below ? `calc(${sy * 100}% + 12px)` : `calc(${((y * zoom.s) / H + zoom.ty) * 100}% - 52px)`;
        tip.classList.add('on');
      } else tip.classList.remove('on');
    },
    // 카메라 = [x, y, w, h] 를 틀 가운데로 키운다(null = 전체)
    look(r, max = 2.2) {
      if (!r) { zoom = { s: 1, tx: 0, ty: 0 }; cam.style.transform = ''; return; }
      const [x, y, w, h] = r;
      const s = Math.min(max, W / (w + 80), H / (h + 80));
      let tx = 0.5 - (s * (x + w / 2)) / W, ty = 0.5 - (s * (y + h / 2)) / H;
      tx = Math.min(0, Math.max(1 - s, tx)); ty = Math.min(0, Math.max(1 - s, ty));
      zoom = { s, tx, ty };
      cam.style.transform = `translate(${tx * 100}%, ${ty * 100}%) scale(${s})`;
    },
  };
}

// 정해진 걸음을 차례로(장면이 보일 때만) — steps = [{ at: ms, run() }]
function timeline(steps, loopMs) {
  let timers = [], live = false;
  const play = () => {
    timers.forEach(clearTimeout); timers = [];
    for (const s of steps) timers.push(setTimeout(s.run, RM ? 0 : s.at));
    if (loopMs && !RM) timers.push(setTimeout(() => live && play(), loopMs));
  };
  return { start() { if (live) return; live = true; play(); }, stop() { live = false; timers.forEach(clearTimeout); timers = []; } };
}

// 숫자 오름
function countUp(el, to, ms = 1200, fmt = (n) => n.toLocaleString('ko-KR')) {
  if (RM) { el.textContent = fmt(to); return; }
  const from = Number(el.dataset.v || 0), t0 = performance.now();
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(tick); else el.dataset.v = to;
  };
  requestAnimationFrame(tick);
}

// 우리 영상(15초 세로 CF · 실제 생성 결과) — 보이면 소리 없이 돌고, 단추로 소리 하나만
const VIDEOS = [
  { id: 'beauty-kyeolon', ind: '뷰티', brand: '결온', title: '세럼 겨울 보습' },
  { id: 'clinic-thermage', ind: '피부과', brand: '한줄피부의원', title: '연말 얼리버드' },
  { id: 'fashion-soyo', ind: '의류', brand: '소요웨어', title: '울 니트 신상' },
  { id: 'food-ohudam', ind: '카페', brand: '오후담', title: '시즌 메뉴' },
  { id: 'commerce-haru', ind: '커머스', brand: '하루곁', title: '호텔 수건 세트' },
];
const SND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M19 6a8 8 0 0 1 0 12"/></svg>';
function phones(root, list = VIDEOS) {
  root.innerHTML = list.map((v) => `<figure class="vf"><div class="vph"><video src="../video-studio-start/src/v/${v.id}.mp4" muted loop playsinline preload="metadata"></video><button class="snd" aria-label="${v.brand} 소리 켜기">${SND}</button></div><figcaption><b>${v.brand}</b><span>${v.ind}</span></figcaption></figure>`).join('');
  const vids = $$('video', root);
  const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting && !RM ? e.target.play().catch(() => {}) : e.target.pause())), { threshold: 0.35 });
  vids.forEach((v) => io.observe(v));
  $$('.snd', root).forEach((b, i) => b.addEventListener('click', () => {
    const on = vids[i].muted;
    vids.forEach((v, j) => { v.muted = j !== i || !on; v.closest('.vph').classList.toggle('loud', j === i && on); });
    if (on) { vids[i].currentTime = 0; vids[i].play().catch(() => {}); }
  }));
}

function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2200);
}

// 조립식 가격(만 원 · 월) — ★2026-12-31 Harold 확정(기본 50 → 20 · 원가 높은 것부터 · 전부 = 더한 값 500 · 패키지 할인 없음 · 그 전 1212 표 = 합 520 · 패키지 400)
const BASE_FEE = { k: 'base', name: '기본', price: 20, desc: '전담마케터, 고객사 방, 이력 관리, 컨펌' };
const MODULES = [
  { k: 'msg', name: '메시징', price: 30, desc: '문자 대행발송, 원할 때 문안까지' },
  { k: 'dm', name: '모바일 DM', price: 40, desc: '편수 제한 없이' },
  { k: 'mail', name: '이메일', price: 30, desc: '편수 제한 없이, 발송비 없음' },
  { k: 'sns', name: 'SNS', price: 50, desc: '게시 계획표와 게시물 15개까지' },
  { k: 'design', name: '디자인', price: 40, desc: '디자인 20장' },
  { k: 'poster', name: '포스터', price: 50, desc: '포스터 20장 이상' },
  { k: 'video', name: '영상', price: 70, desc: '릴스, 숏츠, 영상 CF 5편' },
  { k: 'viral', name: '바이럴', price: 130, desc: '체험단 20명, 블로그 포스팅 월 10회' },
  { k: 'plan', name: '마케팅 기획', price: 40, desc: '매달 마케팅 기획' },
];
const ALL = [BASE_FEE, ...MODULES].reduce((a, m) => a + m.price, 0); // 다 맡기면 = 더한 값 그대로(500)
