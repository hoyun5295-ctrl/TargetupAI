/**
 * 편집 저장 CT 순서 시험 도구(★ 2026-12-22 C199 구현 4R 뒤) — frontend/src/lib/edit-session.ts 를 가짜 서버 · 가짜 시계로 실제로 돌린다.
 * 사건(글자 하나 = 사건 하나)을 아무 순서로나 넣고, 사건마다 지켜야 할 것을 본다. 답 = 어긴 것 한 줄(없으면 null).
 *
 *   T 글 적기 · S 앞 항목 빼기 · A 항목 더하기 · U 되돌리기 · W 0.5초 지남 · O 다른 창이 저장
 *   P 사진 올리기 시작(맨 끝 항목 = 서버 정리로 자리가 바뀌는 곳) · p 사진 끝남 · q 사진 실패(넣을 것 없음) · X 내보내기 누름 · x 내보내기 끝남 · c 보내지 않고 끝남(취소) · L 나가기
 *   r 맨 앞 요청 처리하고 답 · a 처리했지만 답은 아직 · l 처리했는데 답이 끊김 · d 서버에 안 닿고 끊김 · z 끊긴 뒤 서버에 늦게 닿음 · v 늦은 요청이 닿음
 *   b 서버가 뒤 요청을 먼저 처리함(답은 아직) · y 뒤 요청의 답이 먼저 옴
 * 글마다 끝에 붙는 「~」 = 서버가 지우고 저장하는 글(길이 상한으로 잘리는 것과 같은 꼴 · 저장 뒤 화면이 서버 글과 같아야 한다)
 */
type Item = { id: string; img: string | null };
export interface SimDoc { items: Item[]; text: string; sid: string | null }
interface SimPage { id: string; rev: number; doc: SimDoc }
interface Reply { status: number; ok: boolean; data: any }
type Open = (first: any, io: any) => any;

export const SIM_EVENTS = 'TSAUWOPpqXxcLraldzvby';
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** 서버 정리 = 고정 항목 n 은 맨 끝(유의사항 맨 끝 잠금과 같은 꼴 · 화면 문서와 자리 번호가 달라진다) */
const tidy = (d: SimDoc): SimDoc => ({ ...d, text: d.text.replace(/~/g, ''), items: [...d.items.filter((x) => x.id !== 'n'), ...d.items.filter((x) => x.id === 'n')] });
const view = (d: SimDoc) => { const t = tidy(d); return JSON.stringify({ t: t.text, i: t.items }); };
const beat = () => new Promise<void>((r) => setImmediate(r));

export async function runEditSim(open: Open, events: string, rush: (i: number) => boolean = () => false): Promise<string | null> {
  let bad: string | null = null;
  const must = (ok: boolean, why: string) => { if (!ok && !bad) bad = why; };

  // ── 가짜 서버 ──
  let rev = 1;
  let doc: SimDoc = { items: [{ id: 'a', img: null }, { id: 'b', img: null }, { id: 'n', img: null }], text: '', sid: null };
  const saved: string[] = [view(doc)];
  const page = (): SimPage => ({ id: 'p1', rev, doc: clone(doc) });
  type Req = { save: boolean; body?: any; reply: Reply | null; done: (r: Reply) => void };
  const pending: Req[] = [];
  const late: Req[] = [];
  const handle = (q: Req) => {
    if (q.reply) return;
    if (!q.save) { q.reply = { status: 200, ok: true, data: page() }; return; }
    if (q.body.rev !== rev) { q.reply = { status: 409, ok: false, data: { code: 'STALE', error: '판 충돌' } }; return; }
    must(doc.sid !== 'other' || s.page.rev === rev, '화면이 모르는 다른 창 판을 덮음');
    doc = { ...tidy(clone(q.body.doc)), sid: q.body.sid }; rev++;
    saved.push(view(doc));
    q.reply = { status: 200, ok: true, data: page() };
  };
  const cutOff: Reply = { status: 0, ok: false, data: { error: '끊김' } };
  const ask = (save: boolean, body?: any) => new Promise<Reply>((done) => {
    must(!closed, '닫은 뒤에 요청을 보냄');
    if (save) must(!pending.some((q) => q.save), '저장이 동시에 둘');
    pending.push({ save, body: clone(body ?? null), reply: null, done });
  });

  // ── 가짜 시계 ──
  let now = 1_000_000;
  let timers: Array<{ at: number; fn: () => void }> = [];
  const clock = { now: () => now, later: (fn: () => void, ms: number) => { const t = { at: now + ms, fn }; timers.push(t); return () => { timers = timers.filter((x) => x !== t); }; } };
  const wait = (ms: number) => { now += ms; const due = timers.filter((t) => t.at <= now); timers = timers.filter((t) => t.at > now); for (const t of due) t.fn(); };

  // ── 화면 ──
  let closed = false;
  let mine = '';                                    // 마지막으로 받아들여진 내 문서
  let owed: string[] = [];                          // 다른 창 판을 받을 때 되돌리기에 남아야 하는 내 판
  const s: any = open(page(), {
    load: () => ask(false),
    save: (_id: string, body: any) => ask(true, body),
    sidOf: (d: SimDoc) => d.sid,
    draw: () => must(!closed, '닫은 뒤에 화면을 다시 그림'),
    say: (_k: string, t: string) => {
      must(!closed, '닫은 뒤에 알림');
      if (!t.startsWith('다른 창에서')) return;
      live = false;
      must(s.doc.sid === 'other', '내 저장을 다른 창 저장으로 잘못 앎');
      must(work === null, '내보내는 중에 판이 바뀜');
      owed.push(mine);
      mine = view(s.doc);
    },
    clock,
  });
  mine = view(s.doc);
  let n = 0;
  let photo: null | ((ok: boolean) => void) = null;
  let live = false;                                 // 올리는 사진이 아직 이 문서의 것(다른 창 판을 받으면 버려지고 잠금이 풀린다)
  let work: null | { p: SimPage; doc: SimDoc; sent: () => void; end: () => void } = null;
  const accept = (ok: boolean) => { if (ok) { must(work === null, '내보내는 중에 문서가 바뀜'); mine = view(s.doc); } };

  const check = () => {
    if (closed) return;
    must(view(s.doc) === mine, `화면 문서가 내 고침과 다름 ${view(s.doc)} ≠ ${mine}`);
    if (s.state === 'saved') must(view(s.doc) === view(s.page.doc), '저장 안 된 고침이 있는데 「저장됨」');
    if (s.state === 'saved' && !photo) must(s.doc.text === s.page.doc.text, '「저장됨」인데 서버가 저장한 글과 화면 글이 다름');
  };
  const step = (e: string) => {
    if (closed && !'raldzvbyOWpqxc'.includes(e)) return;
    switch (e) {
      case 'T': { const t = `t${++n}.~`; accept(s.change((d: SimDoc) => { d.text += t; }, true)); break; }
      case 'S': accept(s.change((d: SimDoc) => { d.items.shift(); })); break;
      case 'A': { const id = `c${++n}`; accept(s.change((d: SimDoc) => { d.items.push({ id, img: null }); })); break; }
      case 'U': { const ok = s.undo(); accept(ok); if (ok) owed = owed.filter((v) => v !== mine); break; }
      case 'W': wait(500); break;
      case 'O': doc = { ...doc, text: `${doc.text}o${++n}.`, sid: 'other' }; rev++; saved.push(view(doc)); break;
      case 'P': {
        if (photo || !s.doc.items.length) break;
        const at = s.doc.items.length - 1;
        const id = s.doc.items[at].id;
        const img = `img${++n}`;
        void s.during('사진을 올리는', () => new Promise<string>((r) => { live = true; photo = (ok) => { photo = null; live = false; r(ok ? img : ''); }; }), (v: string) => {
          if (!v) return;
          must(s.doc.items[at]?.id === id, '사진이 다른 항목에 들어감');
          if (bad) return;
          accept(s.change((d: SimDoc) => { d.items[at].img = v; }));
        });
        break;
      }
      case 'p': photo?.(true); break;
      case 'q': photo?.(false); break;
      case 'X':
        void s.issue('파일을 받는', (p: SimPage, sent: () => void) => new Promise<void>((end) => {
          must(view(p.doc) === mine, '확인한 판이 화면 문서와 다름');
          must(s.state === 'saved', '저장이 남았는데 내보냄');
          work = { p, doc: s.doc, sent, end };
        }));
        break;
      case 'x': case 'c':
        if (!work) break;
        if (e === 'x') work.sent();
        must(s.doc === work.doc, '내보내는 동안 문서가 바뀜');
        must(s.change((d: SimDoc) => { d.text += '!'; }, true) === false, '내보내는 중에 글이 들어감');
        if (work.p.rev === rev) must(view(doc) === mine, '서버가 낸 판이 화면과 다름');
        { const w = work; work = null; w.end(); }
        break;
      case 'L': void s.leave().then((ok: boolean) => { if (!ok) return; closed = true; must(!live && !work, '작업하는 중에 나감'); must(saved.includes(mine), '저장 안 하고 나감'); }); break;
      default: {
        if (e === 'v') { const q = late.shift(); if (q) handle(q); break; }
        if (e === 'b') { if (pending[1]) handle(pending[1]); break; }
        if (e === 'y') { const [q] = pending.splice(1, 1); if (q) { handle(q); q.done(q.reply!); } break; }
        const q = pending[0];
        if (!q) break;
        if (e === 'a') { handle(q); break; }
        pending.shift();
        if (e === 'z') { if (!q.reply) late.push(q); q.done(cutOff); break; }
        if (e !== 'd') handle(q);
        q.done(e === 'r' ? q.reply! : cutOff);
      }
    }
  };

  for (let i = 0; i < events.length && !bad; i++) {
    step(events[i]);
    if (rush(i)) continue;                          // 앞 일이 끝나기 전에 다음 사건
    await beat();
    check();
  }
  // ── 끝맺음 = 서버가 정상으로 답하면 반드시 다 저장되고 멈춘 것이 없다 ──
  const calm = async () => { for (let i = 0; i < 40 && !bad; i++) { step('p'); step('x'); step('v'); step('W'); step('r'); await beat(); if (!pending.length && !timers.length && !photo && !work) break; } };
  await beat();
  await calm();
  if (!closed && !bad) {
    let all: boolean | null = null;
    void s.saveAll().then((ok: boolean) => { all = ok; });
    await calm();
    must(all !== null, '저장이 끝나지 않고 멈춤');
    if (all === false) { void s.saveAll().then((ok: boolean) => { all = ok; }); await calm(); }
    check();
    must(all === true && s.state === 'saved', `끝에 저장 상태 = ${s.state}`);
    // 보낼 것이 없는 동안 다른 창이 저장한 판은 화면이 아직 모른다(다음 저장 · 받기 때 안다)
    const behind = s.page.rev !== rev;
    must(!behind || doc.sid === 'other', '끝에 서버 판을 모름');
    must(behind || view(s.doc) === view(doc), '끝에 화면과 서버가 다름');
    must(s.busy() === false, '잠금이 풀리지 않음');
    must(behind || JSON.stringify(s.doc.items) === JSON.stringify(doc.items), '끝에 서버가 정리한 순서가 화면에 없음');
    const seen = new Set<string>();
    while (s.canUndo && !bad) { if (!s.undo()) { must(false, '되돌리기가 안 됨'); break; } mine = view(s.doc); seen.add(mine); await calm(); }
    for (const v of owed) must(seen.has(v), `내 판이 되돌리기에 없음 ${v}`);
  }
  return bad;
}
