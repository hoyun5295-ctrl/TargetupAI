/**
 * send-placeholder-gate.ts — 발송 길목의 "미완성 문안" 차단 CT (★ 2026-09-30 프롬프트 점검 WP1)
 *
 * AI 가 문안을 만들 때 사실을 지어내지 않으려고 남겨 두는 "직접 채울 자리"(링크 · 혜택)가 채워지지 않은 채
 * 고객에게 나가는 것을 발송 길목에서 막는다. 판정은 이 파일 하나다 — 길목마다 따로 적지 않는다.
 *
 *   - 링크 자리 = brand-link-core `hasUneditedLinkPlaceholder`(07-02 부터 캠페인 생성 · 직접 발송 길목이 쓰던 판정 그대로 · 문구 · 코드 불변)
 *   - 혜택 자리 = copy-benefit-detector `hasAiFillPlaceholder` — **AI 가 넣는 정확한 문구만** 본다.
 *     고객이 직접 쓴 "[혜택] 30% 할인" 같은 제목 줄은 잡지 않는다(자동발송의 넓은 판정 `hasUneditedBenefitPlaceholder` 를 쓰지 않는 이유).
 *
 * 소비처(발송 길목 전부): routes/campaigns.ts 캠페인 생성 · 예약 문안 수정 · 브랜드메시지 발송 · 옛 동기 직접발송(/direct-send = AI 오퍼레이터 승인 발송) ·
 *   utils/direct-send-core.ts(직접 · 자율 · DM · 대행 공통).
 * 이메일 · DM 발행은 email-ai PLACEHOLDER_PATTERN 을 쓴다.
 * ★ 2026-11-01 여정 재발 방지 배포 2 C4(J13) — 여정(켜기 관문 · 보내기 전 검사)과 자동마케팅 · 플래너의 자리표시 판정도 이 파일이 주인이다.
 *   옛: 여정 켜기(journey-builder) · 보내기 전 검사(journey-pretest-validator · 「[직접 작성해주세요]」 · 「[URL…]」만) · 자동마케팅(autosend-policy)이
 *   저마다 적어 같은 여정 글이 검사는 통과하고 켜기에서 막혔다. 각 판정의 기준(무엇을 자리로 보나)은 옛 켜기 · 자동마케팅 기준 그대로다.
 */
import { hasUneditedLinkPlaceholder, LINK_PLACEHOLDER } from './brand-link-core';
import { findAiFillPlaceholder } from './copy-benefit-detector';
import { findVarTokens, unknownVarNames, STEP0_VAR_NAMES } from './var-tokens';
import { hasCartLiquidVars, hasEventLiquidVars, detectLiquidSyntax } from './liquid-templating';
import { scanSmsText, describeSmsCharFindings } from './message-sanitizer';   // ★ 2026-11-06 C109 D6 막음 글자 판정(글자 CT)
import { recoSlotIssue, hasRecoMark } from './reco-slot';   // ★ 2026-11-13 C133 F2 ① 추천 상품 자리(순수)

export type SendPlaceholderCode = 'LINK_PLACEHOLDER_UNEDITED' | 'BENEFIT_PLACEHOLDER_UNEDITED';

export const LINK_PLACEHOLDER_ERROR = `문안에 링크 자리(${LINK_PLACEHOLDER})가 비어 있습니다. 링크 삽입으로 URL을 넣거나 해당 줄을 지운 뒤 발송해주세요.`;
/** 채우지 않은 자리 안내 — 어느 자리인지 문구를 그대로 보여 준다(혜택 · 기간 · 안내문 등 자리가 여러 종류다). */
export const fillPlaceholderError = (found: string): string =>
  `문안에 직접 채울 자리(${found})가 남아 있습니다. 내용을 직접 적거나 그 줄을 지운 뒤 발송해 주세요.`;

/** 본문 · 제목 등에 채우지 않은 자리가 남았는가. 남았으면 {code, error}, 없으면 null. 링크를 먼저 본다(종전 문구 · 코드 그대로). */
export function findUneditedSendPlaceholder(
  ...texts: Array<string | null | undefined>
): { code: SendPlaceholderCode; error: string } | null {
  const list = texts.map((t) => String(t || ''));
  if (list.some((t) => hasUneditedLinkPlaceholder(t))) return { code: 'LINK_PLACEHOLDER_UNEDITED', error: LINK_PLACEHOLDER_ERROR };
  for (const t of list) {
    const found = findAiFillPlaceholder(t);
    if (found) return { code: 'BENEFIT_PLACEHOLDER_UNEDITED', error: fillPlaceholderError(found) };
  }
  return null;
}

/** ★ 2026-11-22 C160 S2 없는 변수 문장 한 곳 — 여정(journeyCopyIssue) · 발송 길목(findSendCopyIssue)이 같은 글자를 쓴다 */
export const unknownVarMessage = (names: string[]): string =>
  `고객 정보에 없는 변수(${names.map((n) => `%${n}%`).join(', ')})는 보낼 때 빈칸이 돼요. 있는 항목으로 바꾸거나 지워 주세요.`;

/**
 * ★ C160 S2 그 길의 치환이 실제로 채우는 이름 — 매핑 이름(prepareFieldMappings 키) + (주소록 줄을 넘기는 길이면) 0단계 주소록 칸 일곱.
 *   고객 DB 로 보내는 길(캠페인 · 자동발송 · 예약 수정 적재 뒤)에서 `%기타1%` 은 채워지지 않는다(설계서 §0-3 K3).
 */
export function knownSendVarNames(mappingNames: Iterable<string>, addressBook: boolean): ReadonlySet<string> {
  return new Set<string>([...mappingNames, ...(addressBook ? STEP0_VAR_NAMES : [])]);
}

export type SendCopyIssueCode = SendPlaceholderCode | 'UNKNOWN_VARIABLE';

/**
 * ★ C160 S2 발송 길목 판정 한 함수(뿌리 R50 을 전 길목에) — ① 채울 자리(종전 판정 · 문장 · 코드 그대로 · 먼저) ② 본문의 없는 변수.
 *   bodies = 치환을 지나는 글(본문 · 알림톡 대체 본문 · 개인화 치환본) · others = 채울 자리만 보는 글(제목 · 제목은 어느 길에서도 치환하지 않는다).
 *   아는 이름은 필수 인자다 — 길목이 반쪽(채울 자리만)을 부를 수 없다.
 */
export function findSendCopyIssue(
  copy: { bodies: Array<string | null | undefined>; others?: Array<string | null | undefined> },
  knownVarNames: ReadonlySet<string>,
): { code: SendCopyIssueCode; error: string } | null {
  const ph = findUneditedSendPlaceholder(...copy.bodies, ...(copy.others || []));
  if (ph) return ph;
  const unknown = [...new Set(copy.bodies.flatMap((t) => unknownVarNames(t, knownVarNames)))];
  return unknown.length > 0 ? { code: 'UNKNOWN_VARIABLE', error: unknownVarMessage(unknown) } : null;
}

// ★ 2026-06-26 라프레리 신고 fix(옛 journey-builder): 대괄호가 있기만 하면 막던 판정이 「[송파가락점]」 같은 정상 글까지 막았다 →
//   실제 미편집 자리([... 직접/작성해/수정해/입력해 ...] · [URL ...])만 본다.
const JOURNEY_PLACEHOLDER_PATTERN = /\[[^\[\]\n]{0,80}(직접|작성해|수정해|입력해|URL)[^\[\]\n]{0,80}\]/;

/** 여정 칸 글에 채우지 않은 자리가 남았는가(켜기 관문 · 보내기 전 검사 · 점검 응답 공용 · 빈 글 = false — 빈 글은 길이 판정이 본다) */
export function hasUneditedJourneyPlaceholder(text: string | null | undefined): boolean {
  return !!text && JOURNEY_PLACEHOLDER_PATTERN.test(text);
}

export type JourneyCopyIssueCode = 'PLACEHOLDER_UNEDITED' | 'UNSUPPORTED_CHARS' | 'UNKNOWN_VARIABLE' | 'CART_VARIABLE' | 'EVENT_VARIABLE' | 'SUBJECT_VARIABLE' | 'RECO_SLOT';
export interface JourneyCopyIssue { code: JourneyCopyIssueCode; message: string }

/**
 * ★ 2026-11-02 여정 문자 칸의 보낼 글 판정 한 곳(설계서 docs/2026-11-02-journey-automarketing-core-fix-design.md 3-3 · 3-13 · 3-0 CT-J10).
 *   켜기 · 켜기 검증 · 켜진 여정 칸 저장 · 보내기 전 검사 · 실행기 · 상황판 · 담당자 안내가 이 함수 하나를 부른다(검사는 통과 · 발송은 빈칸 = 0).
 *   - 채울 자리([... 직접/작성해/수정해/입력해/URL ...]) = 그대로 나가면 고객이 본다
 *   - 없는 변수 = 그 회사 매핑에 없는 %이름% = 치환이 지워 빈칸으로 나간다(knownVarNames = prepareFieldMappings 의 키)
 *   - 장바구니 변수({{ cart.* }}) = 시작이 장바구니가 아닌 여정에서는 값이 그 여정과 무관한 최근 장바구니거나 빈 값
 *   - 제목의 변수 · 개인화 문법 = 제목은 치환하지 않아(messageUtils prepareSendMessage) 글자 그대로 나간다
 *   - ★ 2026-11-06 C109 D6 — 막음 글자(문자로 보낼 수 없고 바꿀 글자도 없는 글자 · smsCharAction block) = 그대로 나가면 통신사가 반려한다(9401).
 *     뺌 · 바꿈 글자(이모지 · 보이지 않는 글자)는 판정하지 않는다(발송 정리가 지금처럼 고친다 · P2).
 *   - ★ 2026-11-13 C133 F2 ① — 추천 상품 자리(`<추천상품: … || …>`) = 꼴이 틀리거나 · 그 회사에 안 열렸거나 · 문안 A/B 칸이거나 ·
 *     다른 문법 안에 끼었거나 · 제목에 있으면 막는다(reco-slot recoSlotIssue). 자리 글자가 없는 글 = 이 갈래를 지나지 않는다(판정 결과 종전과 같음).
 */
export function journeyCopyIssue(
  copy: { bodies: Array<string | null | undefined>; subjects: Array<string | null | undefined> },
  ctx: {
    knownVarNames: ReadonlySet<string>; cartJourney: boolean;
    /** ★ 2026-12-05 C178 — 사건 커서로 들어오는 여정(진입 사건 값이 있다 · journeyCopyContext · 없으면 아님) */
    eventJourney?: boolean;
    /** 그 회사에 추천 상품이 열려 있는가(journeyCopyContext · 없으면 닫힘) */
    recoAllowed?: boolean;
    /** 그 칸이 문안 A/B 를 쓰는가(추천 자리 판정 · journeyCopyContext 의 넷째 인자 · 없으면 아님) */
    hasVariants?: boolean;
  },
): JourneyCopyIssue | null {
  const bodies = copy.bodies.map((t) => String(t || ''));
  const subjects = copy.subjects.map((t) => String(t || ''));
  for (const t of [...bodies, ...subjects]) {
    const m = JOURNEY_PLACEHOLDER_PATTERN.exec(t);
    if (m) return { code: 'PLACEHOLDER_UNEDITED', message: `채울 자리(${m[0]})가 남아 있어요. 내용을 직접 적거나 그 줄을 지워 주세요.` };
  }
  if (subjects.some((t) => hasRecoMark(t))) return { code: 'RECO_SLOT', message: '제목에는 추천 상품을 넣을 수 없어요. 본문에 넣어 주세요.' };
  for (const t of bodies) {
    const why = recoSlotIssue(t, { allowed: ctx.recoAllowed === true, hasVariants: ctx.hasVariants === true });
    if (why) return { code: 'RECO_SLOT', message: why };
  }
  const blocked: string[] = [];
  for (const [label, list] of [['본문', bodies], ['제목', subjects]] as const) {
    for (const t of list) {
      if (!t) continue;
      const sc = scanSmsText(t);
      const found = sc.findings.filter((f) => f.action === 'block');
      if (found.length > 0) blocked.push(...describeSmsCharFindings(found, { where: label, multiline: sc.multiline, max: 3 }));
    }
  }
  if (blocked.length > 0) {
    return { code: 'UNSUPPORTED_CHARS', message: `문자로 보낼 수 없는 글자가 있어요: ${[...new Set(blocked)].join(', ')}. 그 글자를 빼거나 바꿔 주세요.` };
  }
  const subjVar = subjects.find((t) => findVarTokens(t).length > 0 || detectLiquidSyntax(t));
  if (subjVar) return { code: 'SUBJECT_VARIABLE', message: '제목에는 고객 정보 변수를 넣을 수 없어요(제목은 글자 그대로 나가요). 변수를 빼고 적어 주세요.' };
  const unknown = [...new Set(bodies.flatMap((t) => unknownVarNames(t, ctx.knownVarNames)))];
  if (unknown.length > 0) {
    return { code: 'UNKNOWN_VARIABLE', message: unknownVarMessage(unknown) };
  }
  if (!ctx.cartJourney && bodies.some((t) => hasCartLiquidVars(t))) {
    return { code: 'CART_VARIABLE', message: '장바구니 상품 변수({{ cart.… }})는 장바구니 여정에서만 채워져요. 지우거나 다른 문구로 바꿔 주세요.' };
  }
  if (ctx.eventJourney !== true && bodies.some((t) => hasEventLiquidVars(t))) {
    return { code: 'EVENT_VARIABLE', message: '사건 값 변수({{ event.… }})는 주문 · 재입고처럼 일이 생겨 시작하는 여정에서만 채워져요. 지우거나 다른 문구로 바꿔 주세요.' };
  }
  return null;
}

/**
 * 자동마케팅 · 플래너 발송 출구의 혜택 자리 판정(넓은 판정 · 2026-07-07 기준 그대로).
 *  대상: [혜택 ...] 대괄호 자리 + 「직접 입력/작성해주세요」 문구 잔존.
 */
export function hasUneditedBenefitPlaceholder(text: string): boolean {
  const s = String(text || '');
  if (!s) return false;
  return /\[혜택[^\]]*\]/.test(s) || s.includes('직접 입력해주세요') || s.includes('직접 작성해주세요');
}
