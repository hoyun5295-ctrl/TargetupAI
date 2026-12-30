/**
 * ★ CT: 제안 페이지 열람 기록 스크립트 (★2026-12-24 C209 Harold 「어떤 IP 에서 어디까지 뭘 봤고 뭘 눌렀는지」)
 *
 * 맞춤 제안 주소(/api/pitch/<32자>)와 Team 제안 페이지가 같이 쓴다. 서버가 페이지를 **내줄 때** <head> 바로 뒤에 끼운다
 *   → 이미 발급한 주소 · 손으로 올린 파일도 다시 올리지 않고 같은 기록이 남는다(페이지 파일은 그대로).
 * 방문 번호(id) = 서버가 만들어 열람 감사 기록(details.visit)에도 적는다 → 「연 기록」과 「본 기록」이 번호로 이어진다(시각 · IP 로 짐작하지 않음).
 *
 * 보내는 것(저장 · 상한 = utils/public-visits.ts · 길 = /api/public/visits/start · beat):
 *   start = 열자마자 · beat = 머문 초 + 가장 멀리 본 쪽 + 쪽마다 머문 초(합) + 한 일(지금까지 전부 · 하나가 빠져도 다음 신호가 메운다)
 *   한 일 = { a: 연 뒤 초, k: 's' 본 쪽 | 'c' 누름 | 't' 시도, i: 쪽(0부터), l: 글자, d: 머문 초(s 만) }
 *   ★1230 C223 더한 것 = 'f' 페이지 안의 틀(DM · 메일 예시)을 본 %(d) · 'd' 틀 안에서 누름 · 'v' 영상이 돌아간 초(d) · 여는 신호의 src = 들어온 링크(?p=).
 *     f · v = 틀 · 영상마다 한 줄이고 값만 커진다. 틀은 srcdoc(같은 출처)이라 밖에서 바로 듣는다(틀 파일은 고치지 않는다 · 바깥 사이트 틀은 못 듣고 넘어간다).
 *   30초마다 · 누른 1초 뒤 · 화면을 가릴 때 · 떠날 때. 실패는 전부 삼킨다(페이지에 영향 0).
 * 시도(t · 우클릭 · 저장 · 복사 …) = 맞춤 제안 주소만(tries) · Team 제안 페이지는 보호 스크립트가 서명된 신호로 따로 남긴다(utils/team-pitch.ts).
 * ⛔ 이 파일은 다른 utils 를 부르지 않는다(team-pitch · watch-alert · public-visits 가 부른다).
 */

/** 한 방문에 남기는 「한 일」 상한(저장 · 스크립트 공용) — 넘으면 뒤의 것은 남기지 않는다(쪽별 초 · 머문 시간은 계속 쌓인다) · 떠날 때 보내는 한도(64KB) 안 */
export const PITCH_EVENTS_MAX = 240;
/** 시도 종류(맞춤 제안 = 이 스크립트 · Team = 보호 스크립트의 서명된 신호) — 받는 쪽이 이 목록만 받는다 */
export const PITCH_TRY_KINDS = ['contextmenu', 'save', 'print', 'source', 'copy', 'drag', 'devtools', 'capture'] as const;
/** 글자 상한(쪽 제목 · 누른 단추) */
export const PITCH_EVENT_LABEL_MAX = 40;

// 영상을 본 초 = 화면이 보이고 그 쪽에 있을 때 지나간 0.25초 칸의 수(video.played 는 가린 동안 돌아간 구간까지 섞여 있어 쓰지 않는다)
// F = 맨 처음의 fetch — 예시 DM 은 진짜 통신을 막으려고 fetch 를 바꿔 친다(그 글을 한 장 주소로 내줘도 기록은 나간다)
// ⛔ 이 글 안에 한글을 쓰지 않는다 — 페이지 글자 집합과 무관하게 돌게(이름 없는 단추 · 영상의 글자는 화면이 붙인다)
const RECORDER = String.raw`(function(){
  var C=__CONFIG__,t0=Date.now(),MAX=__MAX__,key=C.id,F=fetch;
  try{var v=localStorage.getItem('hanjul.visitor');if(v&&/^[0-9a-f-]{36}$/i.test(v))key=v;else localStorage.setItem('hanjul.visitor',C.id)}catch(e){}
  function send(path,body,withToken){
    try{
      var h={'Content-Type':'application/json'};
      if(withToken){var t=localStorage.getItem('token');if(t)h.Authorization='Bearer '+t}
      F('/api/public/visits/'+path,{method:'POST',headers:h,body:JSON.stringify(Object.assign({id:C.id,page:C.page,browserKey:key},body)),keepalive:true}).catch(function(){});
    }catch(e){}
  }
  var ref=null;
  try{var r=document.referrer?new URL(document.referrer):null;ref=r&&r.host!==location.host?r.hostname:null}catch(e){}
  var from=null;
  try{from=new URL(location.href).searchParams.get('p')}catch(e){}
  send('start',{src:from,referrerHost:ref},true);
  window.hjlVisit=C.id;
  var deck=null,secs=[],cur=0,far=0,since=null,pending=0,spent=[],log=[],stay=0,stayAt=0,sent='',soon=0,last={},grown=new WeakMap(),ran=new WeakMap(),rev=0;
  function at(){return Math.max(0,Math.round((Date.now()-t0)/1000))}
  function clip(s){return Array.from(String(s||'').replace(/\s+/g,' ').trim()).slice(0,__LABEL__).join('')}
  function text(el){return el?clip(el.innerText||el.textContent):''}
  function where(){
    if(deck&&deck.dataset.cur!=null)return +deck.dataset.cur||0;
    if(!deck&&scrollY>0&&innerHeight+scrollY>=document.documentElement.scrollHeight-2)return Math.max(0,secs.length-1);
    var mid=innerHeight/2;
    for(var i=0;i<secs.length;i++){var b=secs[i].getBoundingClientRect();if(b.top<=mid&&b.bottom>mid)return i}
    return cur;
  }
  function seen(){return stay>=1000?[{a:stayAt,k:'s',i:cur,l:text(secs[cur]&&secs[cur].querySelector('h1,h2,.t,.cover-t,h3')),d:Math.floor(stay/1000)}]:[]}
  function all(){return log.concat(seen()).slice(0,MAX)}
  function tick(){
    if(since===null)return;
    var now=Date.now(),gap=Math.min(60000,now-since);since=now;
    pending+=gap;spent[cur]=(spent[cur]||0)+gap;stay+=gap;
    var w=Math.min(63,where());
    if(w!==cur){log=all();cur=w;stay=0;stayAt=at()}
    far=Math.max(far,cur,Math.min(63,+(deck&&deck.dataset.max)||0));
  }
  function flush(){
    tick();
    var s=Math.min(60,Math.floor(pending/1000)),slides=[],ev=all();
    pending-=s*1000;
    for(var i=0;i<Math.max(1,Math.min(64,secs.length));i++)slides.push(Math.floor((spent[i]||0)/1000));
    var state=far+':'+slides.join()+':'+ev.length+':'+rev;
    if(s>0||state!==sent){sent=state;send('beat',{seconds:s,maxSlide:far,slides:slides,events:ev})}
  }
  function did(k,l){
    tick();
    if(all().length<MAX)log.push({a:at(),k:k,i:cur,l:l});
    clearTimeout(soon);soon=setTimeout(flush,1000);
  }
  function clicked(k){return function(e){
    var el=e.target&&e.target.closest&&e.target.closest('a,button,[role="button"],summary,select,input,video');
    if(el)did(k,clip(el.getAttribute('aria-label'))||text(el.querySelector('b')||el)||(el.tagName==='VIDEO'?'#video':''));
  }}
  addEventListener('click',clicked('c'),true);
  function onView(host){
    if(since===null)return false;
    tick();
    var s=deck&&host.closest&&host.closest('.slide');
    return !s||s===secs[cur];
  }
  function grow(key,k,l,d){
    var r=grown.get(key);
    if(d<1)return;
    if(!r){if(all().length>=MAX)return;r={a:at(),k:k,i:cur,l:clip(l),d:0};grown.set(key,r);log.push(r)}
    if(d>r.d){r.d=d;rev++}
  }
  function down(x){return x&&x.scrollHeight>0?Math.min(1,(x.scrollTop+x.clientHeight)/x.scrollHeight):1}
  function scrolls(d,w,host,name){
    d.addEventListener('scroll',function(e){
      var el=e.target===d?d.scrollingElement||d.documentElement:e.target,big=w.innerHeight*.8,h=null,x;
      if(!(el.scrollTop>0||el.scrollLeft>0))return;
      for(x=el;x;x=x.parentElement)if(x.clientHeight>=big&&x.scrollWidth>x.clientWidth*1.5)h=x;
      var p=h?(h.scrollLeft+h.clientWidth*down(h.children[Math.round(h.scrollLeft/h.clientWidth)]))/h.scrollWidth:el.clientHeight>=big?down(el):0;
      if(onView(host))grow(host,'f',name(),Math.round(Math.min(1,p)*100));
    },{capture:true,passive:true});
  }
  function videos(d,host){
    d.addEventListener('timeupdate',function(e){
      var v=e.target;
      if(!v||v.tagName!=='VIDEO')return;
      var m=ran.get(v)||{at:-9,n:0,s:[]},t=v.currentTime,f=v.closest('figure');
      if(onView(host||v)&&!v.paused)for(var i=Math.floor((t>=m.at&&t-m.at<2?m.at:t)*4);i<t*4;i++)if(!m.s[i]){m.s[i]=1;m.n++}
      m.at=t;ran.set(v,m);
      grow(v,'v',v.getAttribute('aria-label')||v.title||text(f&&(f.querySelector('figcaption b')||f.querySelector('figcaption'))),Math.floor(m.n/4));
    },true);
  }
  videos(document);
  document.addEventListener('load',function(e){
    var f=e.target;
    if(!f||f.tagName!=='IFRAME')return;
    try{
      var d=f.contentDocument;
      if(!d)return;
      d.addEventListener('click',clicked('d'),true);
      scrolls(d,f.contentWindow,f,function(){return f.title||d.title});
      videos(d,f);
      if(C.tries)guard(d);
    }catch(x){}
  },true);
  function tried(k){var n=Date.now();if(last[k]&&n-last[k]<3000)return;last[k]=n;did('t',k)}
  function guard(w){
    w.addEventListener('contextmenu',function(){tried('contextmenu')},true);
    w.addEventListener('copy',function(){tried('copy')},true);
    w.addEventListener('dragstart',function(){tried('drag')},true);
    w.addEventListener('keyup',function(e){if(e.key==='PrintScreen')tried('capture')},true);
    w.addEventListener('keydown',function(e){
      var c=e.code||'',m=e.ctrlKey||e.metaKey;
      if(e.key==='F12'||(m&&(e.shiftKey||e.altKey)&&(c==='KeyI'||c==='KeyJ'||c==='KeyC')))tried('devtools');
      else if(m&&e.shiftKey&&(c==='Digit3'||c==='Digit4'||c==='Digit5'))tried('capture');
      else if(m&&c==='KeyS')tried('save');
      else if(m&&c==='KeyP')tried('print');
      else if(m&&c==='KeyU')tried('source');
    },true);
  }
  if(C.tries){guard(window);addEventListener('beforeprint',function(){tried('print')})}
  document.addEventListener('DOMContentLoaded',function(){
    deck=document.querySelector('.deck');
    secs=Array.from(document.querySelectorAll(deck?'.deck .slide':'header[id],section[id],section.end'));
    if(!secs.length)scrolls(document,window,document,function(){return document.title});
    stayAt=at();
    since=document.visibilityState==='visible'?Date.now():null;
    setInterval(tick,500);setInterval(flush,30000);
    document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')since=Date.now();else{flush();since=null}});
    addEventListener('pagehide',flush);
  });
})();`;

/**
 * 페이지 파일 안에 옛 신호 스크립트가 든 판(1203 ~ 1223 발급본 · 1216 Team 페이지)은 그 시작 검사만 거짓으로 바꿔 재운다 — 한 번 연 것이 두 방문으로 남지 않게.
 * ponytail: 글자 그대로 찾기(옛 판이 둘뿐이라 충분하다). 그 파일들이 모두 새 판으로 바뀌면 지운다.
 */
const OLD_SENDER_GATES: ReadonlyArray<readonly [string, string]> = [
  [String.raw`/^\/api\/pitch\/([a-f0-9]{8})[a-f0-9]{24}$/.exec(location.pathname)`, 'null'],
  ['location.pathname.startsWith("/api/team-pitch/view/")', 'false'],
];

export interface PitchRecorderInput {
  /** 방문 기록의 페이지 이름(`pitch-<앞 8자>` · `team-pitch`) */
  page: string;
  /** 방문 번호(uuid · 서버가 만든 값 · 열람 감사 기록의 details.visit 과 같다) */
  id: string;
  /** 저장 · 복사 · 우클릭 같은 시도도 이 스크립트가 남기는가(맞춤 제안 주소만) */
  tries: boolean;
}

/** 내주는 HTML 에 기록 스크립트를 끼운다 — 자리 = <head> 바로 뒤(큰 파일이 다 내려오기 전에 닫아도 「열었다」가 남는다) · <head> 가 없으면 맨 앞 */
export function withPitchRecorder(html: string, input: PitchRecorderInput): string {
  const config = JSON.stringify({ page: input.page, id: input.id, tries: input.tries }).replace(/</g, '\\u003c');
  const script = `<script>${RECORDER.replace('__CONFIG__', () => config).replace('__MAX__', String(PITCH_EVENTS_MAX)).replace('__LABEL__', String(PITCH_EVENT_LABEL_MAX))}</script>`;
  let page = html;
  for (const [gate, off] of OLD_SENDER_GATES) page = page.replace(gate, () => off);
  const head = /<head\b[^>]*>/i.exec(page);
  const cut = head ? head.index + head[0].length : 0;
  return page.slice(0, cut) + script + page.slice(cut);
}
