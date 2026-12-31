// Team 한줄로 제안 페이지 — 배포판에서만 도는 것(build.js 가 b.html 끝에 넣는다)
// 열람 신호 = 머문 시간 + 가장 멀리 본 칸(backend utils/public-visits.ts · 페이지 이름 team-pitch)
// ★1216 연락 창(대표 전화 · 메일 · 이름)은 뺐다(Harold 「내 전화번호랑 이메일 나오는거 에바야」) · build.js 가 다시 들어오면 멈춘다
(() => {
  // 열람 신호 — 서버가 내준 열람 주소로 열렸을 때만(파일로 연 사본은 아무것도 보내지 않는다)
  // ★1216 주소 = 서명 값(점 둘)이라 옛 「16진수 32자」 검사는 늘 거짓이었다 → 시작 주소만 본다(utils/team-pitch.ts TEAM_PITCH_VIEW_PATH)
  if (!location.pathname.startsWith('/api/team-pitch/view/')) return;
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
