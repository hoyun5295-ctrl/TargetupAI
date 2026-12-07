/**
 * 백엔드 PII masking 7 분류 (§12 #7 Harold 확정).
 * SDK 안 1차 마스킹 + 백엔드 안 2차 마스킹 (이중 안전망).
 * email + 휴대폰 + 카드 + 주민 + URL token + 계좌 + 세션토큰.
 */

const PATTERNS = {
  jwt: /\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/g,
  rrn: /\b(\d{6})-?(\d{7})\b/g,
  card: /\b(\d{4})[-\s]?\d{4}[-\s]?\d{4}[-\s]?(\d{4})\b/g,
  phone: /\b(01[0-9])[-\s]?(\d{3,4})[-\s]?(\d{4})\b/g,
  account: /\b(\d{3})[-\s]?(\d{3})[-\s]?(\d{6})\b|\b(\d{3})\d{8,11}(\d{3})\b/g,
  email: /\b([a-zA-Z0-9])[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g,
};

function maskString(s: string): string {
  let out = s;
  out = out.replace(PATTERNS.jwt, '[REDACTED_TOKEN]');
  out = out.replace(PATTERNS.rrn, (_m, p1) => `${p1}-*******`);
  out = out.replace(PATTERNS.card, (m, p1, p2) => {
    if (m.includes('-')) return `${p1}-****-****-${p2}`;
    return `${p1}********${p2}`;
  });
  out = out.replace(PATTERNS.phone, (m, p1, _p2, p3) => {
    if (m.includes('-')) return `${p1}-****-${p3}`;
    return `${p1}****${p3}`;
  });
  out = out.replace(PATTERNS.account, (m, p1, _p2, p3, q1, q2) => {
    if (m.includes('-') && p1) return `${p1}-***-***${p3.slice(-3)}`;
    if (q1) return `${q1}********${q2}`;
    return m;
  });
  out = out.replace(PATTERNS.email, (m, p1, domain) => {
    const local = m.split('@')[0];
    if (local.length <= 1) return m;
    return `${p1}${'*'.repeat(local.length - 1)}@${domain}`;
  });
  return out;
}

/**
 * ★ 2026-12-07 §26-9 0 ⑪ Agent 에 가는 업체 회신 글 = 가린 꼴(maskPII 몸 · 소비처는 그대로)
 *   ① 토큰(JWT) · 메일 주소를 먼저(로컬 = 첫 글자 + * · 한 글자 로컬 = * · 도메인 그대로 · 숫자 로컬도 여기서 가려짐)
 *   ② 숫자 덩이 = 공백 · 탭으로만 이은 숫자 낱말들 · 낱말 = 숫자를 점 · 빗금 · 쉼표 · 하이픈으로 이은 것(기호는 양쪽이 숫자일 때만 · 쌍점은 시각 HH:MM 안에서만)
 *      글자에 바로 붙고 분이 0 으로 시작하는 H:0M 은 시각이 아니다 = 라벨 숫자 + 쌍점 + 0 으로 시작하는 번호(번호는 모두 0 으로 시작 · 「연락처1:02 1200 3400원하시면」 = 1 이 라벨 · 02 부터 번호 덩이) · 단 숫자 앞 글자 덩이 전체가 때를 말하는 말(오전 · 오후 · 새벽 · 아침 · 점심 · 낮 · 저녁 · 밤)이면 시각(「오후2:05」 · 「군밤1:02」 는 끝 글자만 같아 라벨) · 분이 0 이 아니면 시각(「오후2:30」)
 *      덩이 하나를 낱말 단위로 한 번에 판정한다(번호 하나가 놓일 수 있는 범위 = 덩이 · 금액을 먼저 떼어 경계를 따로 보지 않는다)
 *      - 남기는 낱말 = 날짜 · 시각(YYYY-MM-DD · YYYY.MM.DD · YYYY/MM/DD · MM/DD · HH:MM · 그 둘을 하이픈으로 이은 기간) · 쉼표 금액(1,800,000) · 묶음을 끊는다
 *      - 그 밖의 낱말 = 묶음 · 그 자체로 번호 꼴인 낱말(숫자 10자리 이상 · 0 으로 시작하면 9자리 이상)은 거기서 묶음을 닫는다(「계좌 1002-123-456789 50000원」 = 금액 그대로)
 *      - 묶음의 숫자가 번호 꼴 = 묶음의 숫자 모두 *(기호 · 공백은 남김 · 부분 노출 0)
 *        단 덩이 끝에 단위(원 · 만원 · 천원 · % · 개 · 명 · 건 · 원금은 아님)가 바로 붙고 두 자리 이상 낱말이 모두 백 단위(끝 00)면 가격 나열 = 그대로(「옵션 3 5000 6000 7000 8000원」)
 *   ③ 나머지 글에 maskString(줄바꿈으로 나뉜 휴대폰 꼴 등) · 남긴 날짜 · 금액 · 가격 나열은 거치지 않는다(네 자리 가격 넷이 카드 꼴로 가려지지 않게)
 */
const AGENT_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const AGENT_HM = String.raw`(?:[01]?[0-9]|2[0-3]):[0-5][0-9](?![0-9])`;
const AGENT_TIME_WORD = String.raw`(?:오전|오후|새벽|아침|점심|낮|저녁|밤)`;
const AGENT_NUM = String.raw`(?:(?!(?<=\p{L})(?<!(?<!\p{L})${AGENT_TIME_WORD})[0-9]{1,2}:0)${AGENT_HM}|[0-9]+)`;
const AGENT_WORD = String.raw`${AGENT_NUM}(?:[./,-]${AGENT_NUM})*`;
const AGENT_SPAN_RE = new RegExp(String.raw`${AGENT_WORD}(?:[ \t]+${AGENT_WORD})*`, 'gu');
const AGENT_DATE = String.raw`(?:(?:[0-9]{4}[./-])?(?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12][0-9]|3[01])|${AGENT_HM})`;
const AGENT_KEEP_RE = new RegExp(String.raw`^(?:${AGENT_DATE}(?:-${AGENT_DATE})?|[1-9][0-9]{0,2}(?:,[0-9]{3})+)$`);
const AGENT_UNIT_RE = /(?:[만천]?원(?!금)|%|개|명|건)/y;
// ponytail: 단위 없는 금액 나열 · 끝이 00 이 아닌 가격 나열 · 띄어 쓴 번호 바로 뒤 금액 · 맨숫자 둘이 붙은 「주문 12345678 50000원」은 가린다(개인정보 쪽으로 기움) · 낱말이 모두 백 단위인 번호만 금액으로 남음(드묾)
const agentDigits = (t: string): string => t.replace(/[^0-9]/g, '');
const agentNumberLike = (d: string): boolean => d.length >= 10 || (d[0] === '0' && d.length >= 9);
const agentStar = (t: string): string => t.replace(/[0-9]/g, '*');
/** 숫자 덩이 하나 → 조각(짝수 = 낱말 · 홀수 = 공백)과 지킬 조각(남긴 날짜 · 금액 · 가격 나열 = maskString 을 거치지 않음) */
function agentSpan(span: string, unit: boolean): { parts: string[]; keep: boolean[] } {
  const parts = span.split(/([ \t]+)/);
  const keep = parts.map(() => false);
  let seg: number[] = [];
  const close = (hasUnit: boolean) => {
    if (agentNumberLike(seg.map((i) => agentDigits(parts[i])).join(''))) {
      const big = seg.filter((i) => agentDigits(parts[i]).length > 1);
      if (hasUnit && big.length && big.every((i) => /^[1-9][0-9]*00$/.test(parts[i]))) big.forEach((i) => (keep[i] = true));
      else seg.forEach((i) => (parts[i] = agentStar(parts[i])));
    }
    seg = [];
  };
  for (let i = 0; i < parts.length; i += 2) {
    if (AGENT_KEEP_RE.test(parts[i])) { close(false); keep[i] = true; continue; }
    seg.push(i);
    if (agentNumberLike(agentDigits(parts[i]))) close(false);
  }
  close(unit);
  return { parts, keep };
}
export function maskPIIForAgent(input: string): string {
  const s = String(input ?? '').replace(PATTERNS.jwt, '[REDACTED_TOKEN]').replace(AGENT_EMAIL_RE, (m) => {
    const at = m.indexOf('@');
    const local = m.slice(0, at);
    return `${local.length <= 1 ? '*' : local[0] + '*'.repeat(local.length - 1)}${m.slice(at)}`;
  });
  let out = '';
  let plain = '';
  let from = 0;
  for (const m of s.matchAll(AGENT_SPAN_RE)) {
    const at = m.index ?? 0;
    plain += s.slice(from, at);
    from = at + m[0].length;
    AGENT_UNIT_RE.lastIndex = from;
    const { parts, keep } = agentSpan(m[0], AGENT_UNIT_RE.test(s));
    parts.forEach((t, i) => {
      if (keep[i]) { out += maskString(plain) + t; plain = ''; } else plain += t;
    });
  }
  return out + maskString(plain + s.slice(from));
}

export function maskPII(input: unknown): unknown {
  if (typeof input === 'string') return maskString(input);
  if (Array.isArray(input)) return input.map(maskPII);
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = maskPII(v);
    }
    return out;
  }
  return input;
}

/**
 * ★ 2026-09-27 한줄로 V2 R092 — 사람 이름 가림(첫 글자만 남긴다 · 한 글자는 전부).
 * 외부 AI 지시문·분석 저장·화면 응답에 고객 이름 원문을 싣지 않기 위해 쓴다.
 */
export function maskPersonName(name: unknown): string {
  const s = String(name ?? '').trim();
  if (!s) return '';
  const chars = Array.from(s);
  if (chars.length === 1) return '*';
  return chars[0] + '*'.repeat(chars.length - 1);
}
