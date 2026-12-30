/**
 * dm-interaction-core.ts — DM 인터랙션 순수 코어 (DB-free, ts-node TDD)
 * 실행: npx ts-node packages/backend/src/utils/__tests__/dm-interaction-core.verify.ts
 * 임의 상수 0 — 확률/등급/인원은 호출부(섹션 props·dm_prizes)에서 주입.
 */

// 시드 RNG (xmur3 해시 + mulberry32) — Math.random/Date.now 미사용, 추첨 재현 가능
export function makeSeededRng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = (h ^ (h >>> 16)) >>> 0;
  return function next(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- 룰렛 실시간 ---
export type RouletteSegmentLite = { id: string; label: string; probability: number };
export type SegmentPrize = { prizeId: string; remaining: number };
export type RoulettePick = { segmentId: string; label: string; won: boolean; prizeId: string | null };

/** 가중 랜덤으로 세그먼트 선택. 당첨 세그먼트라도 재고 0이면 won=false(꽝). rng 주입(테스트 결정적). */
export function pickRouletteSegment(
  segments: RouletteSegmentLite[],
  prizeBySegment: Record<string, SegmentPrize>,
  rng: () => number,
): RoulettePick {
  if (!segments || segments.length === 0) {
    return { segmentId: '', label: '', won: false, prizeId: null };
  }
  const weights = segments.map((s) =>
    typeof s.probability === 'number' && s.probability > 0 ? s.probability : 0,
  );
  const total = weights.reduce((acc, w) => acc + w, 0);
  let idx = 0;
  if (total <= 0) {
    idx = Math.min(segments.length - 1, Math.floor(rng() * segments.length));
  } else {
    let r = rng() * total;
    for (let i = 0; i < segments.length; i++) {
      idx = i;
      r -= weights[i];
      if (r < 0) break;
    }
  }
  const seg = segments[idx];
  const prize = prizeBySegment[seg.id];
  const won = !!(prize && prize.remaining > 0);
  return { segmentId: seg.id, label: seg.label, won, prizeId: won ? prize.prizeId : null };
}

/**
 * ★ 2026-09-26 한줄로 V2 R1-27 — 참여자 자격까지 본 룰렛 선택(Harold 결정 「재고 경품 = 발송 링크 수신자만」).
 * stockEligible = 발송 토큰(서버 권위)으로 확인된 수신자. 참이면 종전 선택 그대로.
 * 거짓이면 **경품이 걸린 칸을 후보에서 빼고** 고른다(재고 차감 없음 · 경품 칸에 멈추고 꽝으로 나오는 혼란 없음).
 * 경품 칸뿐이면 recipientsOnly(화면이 "문자 · 메일로 받은 분만 참여할 수 있어요" · ★1206 §26-5 C-6 메일 토큰도 살아 있는 토큰를 보인다).
 */
export function pickRouletteForParticipant(
  segments: RouletteSegmentLite[],
  prizeBySegment: Record<string, SegmentPrize>,
  stockEligible: boolean,
  rng: () => number,
): RoulettePick & { recipientsOnly?: boolean } {
  if (stockEligible) return pickRouletteSegment(segments, prizeBySegment, rng);
  const open = (segments || []).filter((s) => !prizeBySegment[s.id]);
  if (open.length === 0) return { segmentId: '', label: '', won: false, prizeId: null, recipientsOnly: true };
  return pickRouletteSegment(open, {}, rng);
}

// --- 마감 후 자동 랜덤 추첨 ---
export type DrawEntry = { responseId: string; key: string }; // key = customer_id 또는 anonymous_id
export type RankPrize = { prizeId: string; rank: number; count: number };
export type DrawnWinner = { responseId: string; key: string; rank: number; prizeId: string };

/** 응모자 풀에서 등급(rank asc)별 인원만큼 시드 셔플로 추첨. 1인 1회·중복 당첨 제외·응모<인원이면 가능분만. */
export function drawWinners(entries: DrawEntry[], prizesByRank: RankPrize[], seed: string): DrawnWinner[] {
  const rng = makeSeededRng(seed);
  const seen = new Set<string>();
  const pool: DrawEntry[] = [];
  for (const e of entries) {
    if (e.key && seen.has(e.key)) continue;
    if (e.key) seen.add(e.key);
    pool.push(e);
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  const ranks = [...prizesByRank].sort((x, y) => x.rank - y.rank);
  const winners: DrawnWinner[] = [];
  let cursor = 0;
  for (const p of ranks) {
    for (let k = 0; k < p.count && cursor < pool.length; k++) {
      const e = pool[cursor++];
      winners.push({ responseId: e.responseId, key: e.key, rank: p.rank, prizeId: p.prizeId });
    }
  }
  return winners;
}

// --- 엑셀 사전 지정 파싱 ---
export type RawWinnerRow = Record<string, any>;
/** line = 엑셀 행 번호(헤더 1행 + 1-based · 즉석 지정 명단의 거절 문장이 쓴다 · 옛 호출부는 읽지 않는다) */
export type ParsedWinner = { name: string; phone: string; email: string | null; rank: number | null; line?: number };
export type WinnerParseResult = { winners: ParsedWinner[]; errors: { row: number; message: string }[] };

/** 한/영 헤더 모두 허용(이름/name, 전화/phone, 이메일/email, 등급/rank). 행별 오류 수집. */
export function parseWinnerRows(rows: RawWinnerRow[]): WinnerParseResult {
  const winners: ParsedWinner[] = [];
  const errors: { row: number; message: string }[] = [];
  rows.forEach((row, i) => {
    const line = i + 2; // 헤더 1행 + 1-based
    const name = String(row['이름'] ?? row['name'] ?? '').trim();
    const phone = String(row['전화'] ?? row['전화번호'] ?? row['phone'] ?? '').replace(/[^0-9]/g, '');
    const email = String(row['이메일'] ?? row['email'] ?? '').trim();
    const rankRaw = row['등급'] ?? row['rank'];
    if (!name && !phone) {
      errors.push({ row: line, message: '이름·전화가 모두 비어 있음' });
      return;
    }
    if (!phone) {
      errors.push({ row: line, message: '전화번호 누락' });
      return;
    }
    let rank: number | null = null;
    if (rankRaw !== undefined && rankRaw !== null && String(rankRaw).trim() !== '') {
      const n = Number(rankRaw);
      if (!Number.isInteger(n) || n < 1) {
        errors.push({ row: line, message: `등급 값 오류: ${String(rankRaw)}` });
        return;
      }
      rank = n;
    }
    winners.push({ name, phone, email: email || null, rank, line });
  });
  return { winners, errors };
}

// --- 즉석 놀이 지정 명단 계획(§26-4 C-3 · 순수) ---
export type InstantPrize = { id: string; rank: number; name: string; remaining: number };
export type InstantPresetPlan =
  | { ok: true; rows: Array<{ prizeId: string; customerId: string; rank: number; name: string; phone: string; email: string | null }>; skipped: number }
  | { ok: false; error: string };

const maskPhone = (p: string) => (p.length > 4 ? `${'*'.repeat(p.length - 4)}${p.slice(-4)}` : '****');

/**
 * 지정 명단 계획 — 통째 거절이면 쓰기 0(지난 명단 그대로) · 아니면 넣을 줄 + 뺀 수(이미 참여한 고객).
 * 판정 표 = 설계서 §26-4 C-3(파싱 오류 · 고객 기록 없는 번호 · 순위 빈 줄 · 모르는 순위 · 같은 순위 경품 둘 · 같은 고객 두 줄 · 뺀 뒤 0줄 · 계획 수 > 남은 수).
 */
export function planInstantPresets(input: {
  rows: ParsedWinner[];
  parseErrors: { row: number; message: string }[];
  customerByPhone: Map<string, string | null>;
  prizes: InstantPrize[];
  participated: Set<string>;
}): InstantPresetPlan {
  if (input.parseErrors.length > 0) {
    const e = input.parseErrors[0];
    return { ok: false, error: `${e.row}행: ${e.message}` };
  }
  const seen = new Set<string>();
  const rows: Array<{ prizeId: string; customerId: string; rank: number; name: string; phone: string; email: string | null }> = [];
  let skipped = 0;
  for (const w of input.rows) {
    const at = `${w.line ?? '?'}행`;
    const customerId = input.customerByPhone.get(w.phone) || null;
    if (!customerId) return { ok: false, error: `${at}: 번호 ${maskPhone(w.phone)}가 고객 목록에 없어요` };
    if (w.rank === null) return { ok: false, error: `${at}: 순위가 비어 있어요` };
    const same = input.prizes.filter((p) => p.rank === w.rank);
    if (same.length === 0) return { ok: false, error: `${at}: ${w.rank}등 경품이 없어요` };
    if (same.length > 1) return { ok: false, error: `${w.rank}등 경품이 둘이에요. 경품 순위를 하나씩 정해 주세요` };
    if (seen.has(customerId)) return { ok: false, error: `${at}: 같은 고객이 두 줄이에요` };
    seen.add(customerId);
    if (input.participated.has(customerId)) { skipped++; continue; }
    rows.push({ prizeId: same[0].id, customerId, rank: w.rank, name: w.name, phone: w.phone, email: w.email });
  }
  if (rows.length === 0) return { ok: false, error: '올린 명단에 넣을 사람이 없어요' };
  for (const p of input.prizes) {
    const n = rows.filter((r) => r.prizeId === p.id).length;
    if (n > p.remaining) return { ok: false, error: `${p.rank}등 ${p.name}: 지정 ${n}명이 남은 수량 ${p.remaining}개보다 많아요` };
  }
  return { ok: true, rows, skipped };
}

/** 즉석 놀이 당첨 방식(섹션 props.win_mode) — 없거나 모르는 값 = random(지금 룰렛 그대로) */
export type InstantWinMode = 'random' | 'preset_only' | 'mixed';
export function instantWinModeOf(props: { win_mode?: unknown } | null | undefined): InstantWinMode {
  const v = props?.win_mode;
  return v === 'preset_only' || v === 'mixed' ? v : 'random';
}

/** 참여 자격(§26-4 C-3) — 지정 방식이면 문자 · 메일로 받은 사람만 고정 · 아니면 props.entry(없으면 누구나 = 지금) */
export function instantTokenOnly(props: { win_mode?: unknown; entry?: unknown } | null | undefined): boolean {
  return instantWinModeOf(props) !== 'random' || props?.entry === 'token_only';
}

/** 받은 링크로만 참여하는 블록인가(★ C220 §7 · 저장 · 이벤트 목록 · 렌더가 같이 읽음) — 즉석 놀이 = 위 판정 그대로 · 설문 · 선착순 = props.entry(없으면 누구나 = 지금) */
export function recipientsOnly(section: { type?: unknown; props?: any } | null | undefined): boolean {
  if (section?.type === 'roulette') return instantTokenOnly(section.props);
  return (section?.type === 'survey' || section?.type === 'limited_quantity') && section.props?.entry === 'token_only';
}

/** 희망 시간 남기기 = 설문 섹션 하나(질문 date · time · 겉그림 slots) · 일반 설문은 false */
export function isSlotSurvey(type: unknown, props: any): boolean {
  return type === 'survey' && props?.skin?.look === 'slots';
}
/** 그 날짜 · 시간을 지금 남길 수 있는가 — 섹션에 적힌 값 가운데 하나이고 한국 시각으로 아직 안 지남 */
export function slotOpen(props: any, date: unknown, time: unknown, now: number = Date.now()): boolean {
  const has = (id: string, v: unknown) => (Array.isArray(props?.questions) ? props.questions : []).some((q: any) => q?.id === id && Array.isArray(q.options) && q.options.includes(v));
  return has('date', date) && has('time', time) && Date.parse(`${date}T${time}:00+09:00`) > now;
}
/** 남긴 시간을 사람이 읽는 글로 — 2027-01-05 · 14:00 → 「1/5 화 14:00」 */
export function slotText(date: unknown, time: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''));
  const day = m ? `${+m[2]}/${+m[3]} ${'일월화수목금토'[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()]}` : '';
  return [day, String(time ?? '').trim()].filter(Boolean).join(' ');
}

/** 룰렛 확률 합계(A 룰렛 editor 검증 공용). */
export function sumProbabilities(segments: { probability?: number }[]): number {
  return segments.reduce((acc, s) => acc + (typeof s.probability === 'number' ? s.probability : 0), 0);
}

// --- 결과 분석(G) — 실데이터만, 임의 상수 0 ---
export type EventInsightStats = {
  total_responses: number;
  unique_participants: number;
  views: number;
  winners: number;
  by_section: Array<{ section_type: string; responses: number; members: number }>;
};
export type EventInsight = { hasData: boolean; headline: string; lines: string[] };
