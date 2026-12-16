// Team 한줄로 제안 페이지 — 배포판에서만 도는 것(build.js 가 b.html 의 목업 표지 · 알림 대신 넣는다)
// ① 신청 · 상담 단추 = 연락 창(전화 · 메일) ② 열람 신호 = 머문 시간 + 가장 멀리 본 칸(backend utils/public-visits.ts · 페이지 이름 team-pitch)
(() => {
  // ① 연락 창
  const sheet = document.createElement('div');
  sheet.className = 'contact';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'contactT');
  sheet.innerHTML = `<div class="contact-in"><button class="contact-x" aria-label="닫기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    <p class="eb">무료로 한 달 써 보기</p><h3 id="contactT">${sen('전화나 메일 한 통이면 시작합니다')}</h3>
    <p class="contact-l">${sen('전담마케터가 고객사 방을 열고 첫 시안부터 올려 드립니다. 첫 한 달은 무료입니다.')}</p>
    <a class="btn btn-acc" href="tel:010-5295-8517">010-5295-8517 전화하기</a>
    <a class="btn btn-line" href="mailto:ceo@invitocorp.com?subject=${encodeURIComponent('Team 한줄로 무료 한 달 신청')}">ceo@invitocorp.com</a>
    <p class="contact-f">주식회사 인비토 대표이사 유호윤</p></div>`;
  document.body.append(sheet);
  let back = null;
  const close = () => { sheet.classList.remove('on'); back?.focus(); };
  const open = (from) => { back = from; sheet.classList.add('on'); $('.contact-x', sheet).focus(); };
  $$('[data-cta]').forEach((b) => b.addEventListener('click', () => open(b)));
  sheet.addEventListener('click', (e) => { if (e.target === sheet || e.target.closest('.contact-x')) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet.classList.contains('on')) close(); });

  // ② 열람 신호 — 한 번 쓰는 주소로 열렸을 때만(파일로 연 사본은 아무것도 보내지 않는다)
  if (!/^\/api\/team-pitch\/view\/[a-f0-9]{32}$/.test(location.pathname)) return;
  const secs = $$('header[id], section[id], section.end');
  let far = 0;
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) far = Math.max(far, secs.indexOf(e.target)); }), { threshold: 0.3 });
  secs.forEach((s) => io.observe(s));
  const uuid = () => {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
  };
  const id = uuid();
  let browserKey = id;
  try { const v = localStorage.getItem('hanjul.visitor'); if (v && /^[0-9a-f-]{36}$/i.test(v)) browserKey = v; else localStorage.setItem('hanjul.visitor', id); } catch (e) {}
  const base = { id, page: 'team-pitch', browserKey };
  const send = (path, body, withToken) => {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (withToken) { const t = localStorage.getItem('token'); if (t) headers.Authorization = `Bearer ${t}`; }
      fetch(`/api/public/visits/${path}`, { method: 'POST', headers, body: JSON.stringify({ ...base, ...body }), keepalive: true }).catch(() => {});
    } catch (e) {}
  };
  send('start', { src: null, referrerHost: null }, true);
  let since = document.visibilityState === 'visible' ? Date.now() : null, pending = 0, sentMax = -1;
  const take = () => {
    if (since !== null) { const now = Date.now(); pending += now - since; since = now; }
    const s = Math.min(60, Math.floor(pending / 1000));
    pending -= s * 1000;
    return s;
  };
  const flush = () => {
    const seconds = take();
    if (seconds > 0 || far !== sentMax) { sentMax = far; send('beat', { seconds, maxSlide: far }); }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') since = Date.now(); else { flush(); since = null; } });
  addEventListener('pagehide', flush);
  setInterval(flush, 30000);
})();
