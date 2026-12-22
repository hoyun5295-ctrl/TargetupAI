/**
 * lib/edit-session.ts — 편집 저장 CT(★ 2026-12-22 C199 구현 4R 뒤 · 설계서 docs/2026-12-21-c199-event-page-studio-design.md §3-3)
 *
 * 문서 하나를 여는 동안의 결정을 전부 여기서 내린다 = 저장 순서 · 되돌리기 · 다른 창과의 판 충돌 · 밖에서 끝나는 작업 · 나가기 · 내보낼 판.
 * 화면은 이 함수들을 부르고 답을 보여 주기만 한다(저장 순번 · 잠금 · 판 비교를 화면에 쓰지 않는다).
 * 문서 꼴 · 통신 · 화면 틀을 모른다(부르는 쪽이 io 로 넘김) → backend/src/utils/__tests__/c199-edit-session-1222.test.ts 가
 * 저장 지연 · 답 끊김 · 다른 창 저장 · 사진 올리기 · 되돌리기 · 받기의 순서를 바꿔 가며 실제로 돌린다.
 *
 * 지키는 것
 *   1. 받아들인 고침(change 답 true)은 지금 문서나 되돌리기 기록 안에 늘 있다.
 *   2. 저장은 한 번에 하나 · 서버가 거절(4xx)하지 않은 저장은 들어갔을 수 있음 → 그 저장의 표(sid)로 내 저장인지 가린다.
 *   3. 밖에서 끝나는 작업(during)은 그 사이 구조가 안 바뀌었을 때만 넣는다(글 고치기는 계속 됨).
 *   4. 내보내기(issue)는 고친 것을 다 저장하고 서버가 방금 답한 같은 판(Ready)으로만 한다 · 끝날 때까지 문서가 바뀌지 않는다.
 *   5. 서버 요청은 저장 차례(run)나 잡은 작업(held) 안에서만 돈다 = 뒤늦게 와서 다음 작업을 건드리는 답이 없다.
 *   6. 저장이 다 끝나면 화면 문서 = 서버가 저장한 문서(서버가 고치거나 자른 것이 「저장됨」 뒤에 숨지 않게).
 */

export type SaveState = 'saved' | 'dirty' | 'saving' | 'failed';
export interface EditPage<D> { id: string; rev: number; doc: D }
export interface EditReply { status: number; ok: boolean; data: any }
export interface EditIo<D> {
  load(id: string): Promise<EditReply>;
  save(id: string, body: { doc: D; rev: number; sid: string }): Promise<EditReply>;
  /** 서버 문서에 남은 마지막 저장의 표 */
  sidOf(doc: D): string | null;
  /** 화면을 다시 그린다(값은 page · doc · state 로 읽음) */
  draw(): void;
  say(kind: 'info' | 'error', text: string): void;
  /** 시험용 시계(안 주면 진짜 시계) */
  clock?: { now(): number; later(fn: () => void, ms: number): () => void };
}

declare const READY: unique symbol;
/** 내보내도 되는 판 = issue 가 준 것만(이 꼴을 받는 함수는 다른 값으로 부를 수 없다) */
export type Ready<P> = P & { readonly [READY]: true };

export interface EditSession<D, P extends EditPage<D>> {
  readonly id: string;
  /** 서버가 마지막으로 답한 것(점검 · 미리보기) */
  readonly page: P;
  /** 화면의 지금 문서(바뀔 때마다 새 객체 = 같은 객체면 그대로) */
  readonly doc: D;
  readonly state: SaveState;
  readonly canUndo: boolean;
  /** 내보내는 중(문서가 바뀌지 않음) */
  readonly frozen: boolean;
  /** 틀린 채 떠 있는 칸이 있는가 */
  readonly hasBad: boolean;
  /** 고치기 · 답 = 받아들였는가. text = 글(0.5초 모아 저장 · 밖에서 끝나는 작업 중에도 됨) */
  change(fn: (d: D) => void, text?: boolean): boolean;
  undo(): boolean;
  /** 밖에서 끝나는 작업 하나(사진 올리기 · 블록 만들기) · put = 구조가 그대로일 때만 불린다 · 답 = 넣었는가 */
  during<T>(why: string, work: () => Promise<T>, put: (value: T) => void): Promise<boolean>;
  /** 내보내기(압축 · 코드 · 올렸는지 확인) = 다 저장 → 서버가 방금 답한 같은 판 → work · 못 하면 알리고 null
   *  sent = 서버에 내보내기를 보내기 직전에 부른다(보냈으면 답이 끊겨도 받음 상태를 다시 읽고 푼다 · 안 보냈으면 = 취소 · 점검 남음 = 바로 푼다) */
  issue<T>(why: string, work: (p: Ready<P>, sent: () => void) => Promise<T>): Promise<T | null>;
  /** 칸이 틀린 채 떠 있음을 알림(하나라도 있으면 내보내지 않는다) */
  flag(key: string, wrong: boolean): void;
  /** 남은 저장을 끝냄 · 답 = 다 저장됨 */
  saveAll(): Promise<boolean>;
  /** 밖에서 끝나는 작업 · 내보내기 중인가(중이면 알리고 true) */
  busy(): boolean;
  /** 저장을 끝내고 닫음 · 답 = 닫힘(false = 그대로 머묾) */
  leave(): Promise<boolean>;
  /** 저장을 기다리지 않고 닫음(뒤에 온 답은 아무것도 바꾸지 않는다) */
  close(): void;
}

const TEXT_WAIT_MS = 500;
const TEXT_UNDO_MS = 1500;
const HIST_MAX = 60;
const LOST_MAX = 20;
const realClock = {
  now: () => Date.now(),
  later: (fn: () => void, ms: number) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
};
const newSid = () => Array.from({ length: 12 }, () => Math.floor(Math.random() * 36).toString(36)).join('');

export function openEditSession<D, P extends EditPage<D>>(first: P, io: EditIo<D>): EditSession<D, P> {
  const id = first.id;
  const clock = io.clock || realClock;
  let page = first;
  let doc = first.doc;
  let rev = first.rev;
  let next: D | null = null;                        // 다음에 보낼 문서
  let typing: D | null = null;                      // 0.5초 모으는 글
  let stopTimer: () => void = () => {};
  let run: Promise<boolean> | null = null;          // 보내는 중
  let failed = false;
  let lost: string[] = [];                          // 들어갔을 수 있는 저장의 표
  let held: { why: string; freeze: boolean } | null = null;
  let leaving = false;
  let closed = false;
  let hist: string[] = [];
  let lastText = 0;
  const bad = new Set<string>();

  const draw = () => { if (!closed) io.draw(); };
  const say = (kind: 'info' | 'error', text: string) => { if (!closed) io.say(kind, text); };
  const keep = (d: D) => { hist = [...hist.slice(1 - HIST_MAX), JSON.stringify(d)]; };

  // ── 저장 ──
  /** 서버 문서로 갈음 = 더 보낼 것이 없고, 자리 번호로 넣을 작업(during)이 기다리지 않을 때만 */
  const settle = () => { if (!next && !typing && (!held || held.freeze)) doc = page.doc; };
  /** 다른 창이 고친 판을 받아들임 · 내 판은 되돌리기에 남김 · 기다리던 작업의 결과는 이 판에 넣지 않음 */
  const adopt = (p: P) => {
    stopTimer();
    keep(doc);
    next = null; typing = null; failed = false; lost = []; held = null; lastText = 0;
    page = p; rev = p.rev; doc = p.doc;
    say('info', '다른 창에서 이 페이지를 먼저 고쳤어요. 최신 판을 불러왔어요. 내가 고친 판은 되돌리기로 돌아갈 수 있어요.');
    draw();
  };
  const loop = async (): Promise<boolean> => {
    try {
      while (next && !closed) {
        const sending: D = next;
        next = null;
        const sid = newSid();
        const r = await io.save(id, { doc: sending, rev, sid });
        if (closed) return false;
        if (r.ok && r.data?.id === id) {
          page = r.data as P; rev = page.rev; failed = false; lost = [];
          settle();
          draw();
          continue;
        }
        if (!(r.status >= 400 && r.status < 500)) lost = [...lost.slice(1 - LOST_MAX), sid];
        if (r.data?.code === 'STALE') {
          const g = await io.load(id);
          if (closed) return false;
          if (g.ok && g.data?.id === id) {
            const theirs = g.data as P;
            const mark = io.sidOf(theirs.doc);
            if (!mark || !lost.includes(mark)) { adopt(theirs); return false; }
            // 답만 잃은 내 저장이 들어가 있었다 = 그 판 위에 이어서 보낸다
            rev = theirs.rev; lost = []; failed = false;
            if (!next) next = sending;
            continue;
          }
        }
        failed = true;
        if (!next) next = sending;                  // 다음 고침 · 받기 · 나가기 때 다시 보냄
        say('error', r.data?.error || '저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
        return false;
      }
      return !closed;
    } finally {
      run = null;                                   // 끝나는 그 자리에서 비운다(틈에 들어온 고침이 안 보내진 채 남지 않게)
      draw();
    }
  };
  const drain = (): Promise<boolean> => {
    if (run) return run;
    if (closed || !next) return Promise.resolve(!closed && !failed);
    run = loop();
    draw();
    return run;
  };
  const takeTyping = () => { stopTimer(); if (typing) { next = typing; typing = null; } };
  const flush = async (): Promise<boolean> => {
    for (;;) {
      if (closed) return false;
      takeTyping();
      if (!next && !run) return !failed;
      if (!(await drain())) return false;
    }
  };
  const commit = (text: boolean) => {
    stopTimer();
    if (text) {
      typing = doc;
      stopTimer = clock.later(() => { takeTyping(); void drain(); }, TEXT_WAIT_MS);
    } else {
      typing = null; next = doc;
      void drain();
    }
    draw();
  };
  /** 서버 판을 다시 읽음(issue 안에서만 = 다 저장됐고 문서가 멈춰 있다) · 같은 판 = 점검 · 받음 상태만 새로 / 다른 창이 고친 판 = 받아들임 */
  const sync = async (): Promise<P | null> => {
    const r = await io.load(id);
    if (closed || !r.ok || r.data?.id !== id) return null;
    const p = r.data as P;
    if (p.rev === rev) { page = p; draw(); }
    else if (p.rev > rev) adopt(p);
    return p;
  };

  // ── 작업 하나씩 ──
  const busy = () => {
    if (!held) return false;
    say('info', `${held.why} 중이에요. 끝난 뒤 다시 눌러 주세요.`);
    return true;
  };
  const take = (why: string, freeze: boolean) => {
    if (closed || leaving || busy()) return null;
    held = { why, freeze };
    draw();
    return held;
  };
  /** 답 = 잡았을 때의 구조 그대로인가 */
  const drop = (mine: object) => { const same = held === mine; if (same) held = null; return same && !closed; };

  return {
    id,
    get page() { return page; },
    get doc() { return doc; },
    get state() { return run ? 'saving' : failed ? 'failed' : typing ? 'dirty' : 'saved'; },
    get canUndo() { return hist.length > 0; },
    get frozen() { return !!held && held.freeze; },
    get hasBad() { return bad.size > 0; },
    busy,
    saveAll: flush,
    change(fn, text = false) {
      if (closed || leaving) return false;
      if (held && (held.freeze || !text)) { busy(); return false; }
      const to: D = JSON.parse(JSON.stringify(doc));
      fn(to);
      const now = clock.now();
      if (!text || now - lastText > TEXT_UNDO_MS) keep(doc);
      lastText = text ? now : 0;
      doc = to;
      commit(text);
      return true;
    },
    undo() {
      if (closed || leaving || !hist.length || busy()) return false;
      doc = JSON.parse(hist[hist.length - 1]);
      hist = hist.slice(0, -1);
      lastText = 0;
      commit(false);
      return true;
    },
    async during(why, work, put) {
      const mine = take(why, false);
      if (!mine) return false;
      const value = await work().catch((e) => { drop(mine); draw(); throw e; });
      const same = drop(mine);
      if (same) put(value);                         // 푼 그 자리에서 넣는다(사이에 다른 고침이 끼지 않게)
      else say('info', '그 사이 페이지가 바뀌어 넣지 않았어요. 다시 해 주세요.');
      if (!run) settle();
      draw();
      return same;
    },
    async issue(why, work) {
      if (bad.size) { say('info', '빨간 글씨로 표시된 칸을 먼저 고쳐 주세요.'); return null; }
      const mine = take(why, true);
      if (!mine) return null;
      let sent = false;
      try {
        if (!(await flush())) return null;
        const want = rev;
        const p = await sync();
        if (closed || held !== mine) return null;   // 다른 창이 고친 판 = sync 가 받아들이고 알렸다
        if (!p || p.rev !== want) { say('error', '지금 상태를 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.'); return null; }
        return await work(p as Ready<P>, () => { sent = true; });
      } finally {
        if (sent && held === mine && !closed) await sync();   // 받음 상태를 서버 기준으로(전송이 끊겨도 다시 받기가 유료로 보이지 않게) · 풀기 전에 끝낸다
        drop(mine);
        draw();
      }
    },
    flag(key, wrong) {
      if (bad.has(key) === wrong) return;
      if (wrong) bad.add(key); else bad.delete(key);
      draw();
    },
    async leave() {
      if (closed || leaving || busy()) return false;
      leaving = true;                               // 나가는 동안 고치기 막음(저장이 끝난 뒤 들어온 글이 버려지지 않게)
      if (!(await flush())) { leaving = false; return false; }
      closed = true;
      return true;
    },
    close() { closed = true; stopTimer(); },
  };
}
