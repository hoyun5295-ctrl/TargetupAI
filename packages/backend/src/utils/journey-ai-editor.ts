/**
 * CT utils/journey-ai-editor.ts (2026-06-29 신설)
 *
 * 대화형 여정 수정 — 생성된 여정 패키지(초안)에 사용자가 자연어로 요청한 변경을 AI가 반영.
 *   예: "2단계 하루 늦추고 VIP만 보내줘" → 해당 step delayHours 조정 + 조건 추가.
 *   생성기(journey-ai-generator)는 message 전용이라 재사용 불가 — wait/condition/알림톡 step을 보존해야 하므로 별도 정규화.
 *
 * 영구 룰 정합:
 *  - 구체 혜택(%/원/무료/쿠폰/할인/적립) 임의 생성 금지 (feedback_ai_no_arbitrary_benefit) — placeholder 유지
 *  - (광고)/무료수신거부/제목 = 시스템 자동 합성 (본문 직접 작성 X)
 *  - 회사 격리: companyId 전달 (월 한도 + 통계)
 *  - 초안 패키지 편집만 — 저장/발송 경로 무변경 (프론트가 setAiPkg)
 */

import { UserFacingError } from './http-error';
import { journeyCopyGround } from './journey-copy-facts';
import { composeVoicePrompt, VOICE_KIND_BY_STEP } from './brand-voice-prompt';
import { extractJsonFromAiText, aiStr } from './ai-json';
import { callAIWithFallback } from '../services/ai';
import { sanitizeForSms } from './message-sanitizer';
import { journeyRevisedCopy, journeyRevisedKept, copyPinned } from './journey-ai-copy';   // ★ 2026-11-11 C126 여정 AI 글의 변수 꼴 CT(고치기)
import { stripAdParts, ensureSenderName } from './messageUtils';
import { query } from '../config/database';
import { withScopedBrandName } from './brand-scope';
import { resolveJourneyAdFlag } from './journey-ad-policy';
// ★ 2026-08-08 이어달리기 — 고정된 트리거는 편집으로 풀리지 않는다(설계서 §6).
import { isImplementedTriggerEvent, isCreatableTriggerEvent, triggerTemplateCode, contractReentryPolicy, defaultGoalExitFor, storageTemplateCodeFor } from './journey-trigger-capability';
// ★ 2026-09-29 여정 V2 0차 ⑧⑩ — 칸 종류 · 개수 · 대기 상한은 CT 한 곳. 넘치면 자르지 않고 거부 · 모르는 종류는 거부.
import { resolveStepType, assertStepsWithinLimit, clampStepDelayHours, MAX_JOURNEY_STEPS, MAX_MESSAGE_STEPS, MAX_WAIT_TIMEOUT_HOURS, JourneyInputError, JOURNEY_SUBJECT_MAX_CHARS } from './journey-step-limits';
// ★ 2026-09-29 여정 V2 0차 ② — AI 가 낸 대상 조건 중 쓸 수 없는 것은 빼고 "반영 안 됨"으로 알린다.
import { partitionCustomerConditions } from './journey-target-extractor';
import { formatConditionMenuForAi } from './journey-condition-fields';
import { describeJourneyTrigger, describeJourneyTarget } from './journey-step-format';
// ★ 2026-08-08 — 편집 결과도 생성과 같은 기계 차단을 지난다(프롬프트는 경계가 아니다).
import { replaceInventedBenefits, claimsInventedEfficacy, readingUnit, EFFICACY_PROMPT_RULES, EFFICACY_REWRITE_RULE, findSeasonWords } from './copy-benefit-detector';

type ChannelType = 'sms' | 'lms' | 'mms' | 'kakao';

export interface EditJourneyInput {
  companyId: string;
  /** ★ 2026-12-16 C190 저장 전 패키지 = 요청 계정(전송자 명칭 = 그 계정 범위 브랜드명) */
  userId: string | null;
  /** 프론트 AIJourneyPackage(풍부 step) — 초안 상태 */
  currentPackage: any;
  instruction: string;
}


function clampInt(v: any, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

// 풍부 step 정규화 — 유형/채널/알림톡/조건 보존 (생성기의 message 전용 정규화와 분리)
function normalizeStep(s: any, idx: number): any {
  // ★ 2026-09-29 V2 0차 ⑩ — 옛: 모르는 종류는 문자로 바꿨다. 이제 거부한다(라우트 400).
  const stepType = resolveStepType(s?.stepType, `수정 결과 ${idx + 1}번째 칸`);
  const channel: ChannelType = ['sms', 'lms', 'mms', 'kakao'].includes(s?.channel) ? s.channel : 'lms';

  const base: any = {
    stepOrder: idx + 1,
    stepType,
    // ★ 2026-09-29 V2 0차 ⑧ — 옛: 720시간(30일)으로 잘랐다. 담당자가 넣은 60일 대기가 수정 한 번에 30일이 됐다.
    delayHours: clampStepDelayHours(s?.delayHours),
    stepIntent: String(s?.stepIntent || '').slice(0, 100),
  };

  // 대기 방식 보존
  if (['relative', 'relative_at_hour', 'specific_hour', 'next_business_day'].includes(s?.delayMode)) {
    base.delayMode = s.delayMode;
    if (s.delayMode === 'relative_at_hour' || s.delayMode === 'specific_hour') {
      base.targetHourKst = clampInt(s?.targetHourKst, 0, 23, 9);
    }
  }

  if (stepType === 'condition') {
    // 조건 객체는 그대로 보존 (프론트가 추가 검증)
    base.channel = channel;
    base.messageTemplate = '';
    base.subject = '';
    base.isAd = false;
    if (s?.conditionJsonb && typeof s.conditionJsonb === 'object') base.conditionJsonb = s.conditionJsonb;
    // ★ 2026-09-29 V2 0차 ⑧ — 갈림 도착 칸 보존. 옛: 옮기지 않아 수정 한 번에 "안 샀으면 리마인드" 갈래가 "종료"가 됐다.
    const g = Number(s?.notMetGoto);
    if (s?.notMetGoto != null && Number.isFinite(g) && g > 0) base.notMetGoto = Math.floor(g);
    return base;
  }

  // ★ 2026-11-11 C129(D7) — 끝 칸도 글이 없다(옛: 문자 칸 갈래로 떨어져 AI 가 실은 본문 · 제목이 남았다)
  if (stepType === 'end') {
    base.channel = channel;
    base.messageTemplate = '';
    base.subject = '';
    base.isAd = false;
    return base;
  }

  if (stepType === 'wait') {
    base.channel = channel;
    base.messageTemplate = '';
    base.subject = '';
    base.isAd = false;
    // ★ 2026-09-29 V2 0차 ⑧ — 사건 대기(구매 오면 바로 · 최대 N시간) 보존. 옛: 수정 한 번에 시간 대기로 바뀌었다.
    if (typeof s?.waitEventName === 'string' && s.waitEventName.trim()) {
      base.waitEventName = s.waitEventName.trim().slice(0, 50);
      const t = Number(s?.waitTimeoutHours);
      if (Number.isFinite(t) && t > 0) base.waitTimeoutHours = Math.min(MAX_WAIT_TIMEOUT_HOURS, Math.floor(t));
    }
    return base;
  }

  // message step
  base.channel = channel;
  const rawMessage = String(s?.messageTemplate || '').slice(0, 2000);
  const rawSubject = channel === 'sms' ? '' : String(s?.subject || '').slice(0, JOURNEY_SUBJECT_MAX_CHARS);
  // 순수 본문/제목만 보존 — (광고)/무료수신거부는 발송·미리보기 시 합성 (이중부착 방지)
  base.messageTemplate = stripAdParts(sanitizeForSms(rawMessage).sanitized);
  base.subject = stripAdParts(sanitizeForSms(rawSubject).sanitized);
  base.isAd = resolveJourneyAdFlag(channel, s?.isAd);   // ★ 2026-11-02 알림톡 = 정보성도 CT 안(CT-J8)

  // 알림톡(kakao) 설정 보존
  if (channel === 'kakao') {
    if (s?.alimtalkProfileId) base.alimtalkProfileId = String(s.alimtalkProfileId);
    if (s?.alimtalkTemplateCode) base.alimtalkTemplateCode = String(s.alimtalkTemplateCode);
    if (s?.alimtalkVariableMap && typeof s.alimtalkVariableMap === 'object') base.alimtalkVariableMap = s.alimtalkVariableMap;
    if (s?.alimtalkNextType) base.alimtalkNextType = s.alimtalkNextType;
    if (s?.alimtalkNextContents != null) base.alimtalkNextContents = String(s.alimtalkNextContents);
    if (s?.alimtalkNextSubject != null) base.alimtalkNextSubject = String(s.alimtalkNextSubject);
  }
  // MMS 이미지 보존
  if (channel === 'mms' && Array.isArray(s?.mmsImagePaths)) base.mmsImagePaths = s.mmsImagePaths.slice(0, 3).map((p: any) => String(p));
  // ★ 2026-09-29 V2 (회의론자 0차 검증 1 · 치명) — 날짜축 칸의 D-N 보존. 옛: 버려져 D-N 칸이 전부 지연 0이 됐다.
  const ao = Number(s?.anchorOffsetDays);
  if (s?.anchorOffsetDays != null && Number.isFinite(ao) && ao >= 0) base.anchorOffsetDays = Math.floor(ao);

  return base;
}

/**
 * 초안 여정 패키지에 자연어 수정 요청을 AI로 반영해 전체 패키지를 반환.
 * 발송·돈 경로 무변경 — 프론트 setAiPkg 용 초안 편집.
 */
export async function editJourneyPackage(input: EditJourneyInput): Promise<any> {
  const cur = input.currentPackage || {};
  const instruction = String(input.instruction || '').trim();
  if (instruction.length < 2) throw new JourneyInputError('고칠 내용을 조금 더 적어 주세요.');

  // ★ 2026-08-08 이어달리기 — 고정된 시작 신호는 편집으로 풀리지 않는다.
  //   후처리로 트리거만 되돌리면 **문안은 다른 대상 기준으로 다시 쓰인 채** 남아 대상과 내용이 갈린다.
  //   그래서 AI에게 전제를 먼저 주고(아래 프롬프트), 결과는 계약값으로 다시 고정한다(아래 후처리).
  const presetTrigger = typeof cur.presetTriggerEvent === 'string' && isCreatableTriggerEvent(cur.presetTriggerEvent)
    ? cur.presetTriggerEvent : null;
  // ★ 2026-09-29 V2 (회의론자 0차 검증 1 · 치명) — 정보 알림 · 날짜축 · 1회 발송(시작 방식이 정해진 패키지)은
  //   시작 방식 · 트리거 · 대상 · 날짜 설정을 받은 그대로 돌려준다(프리셋과 같은 규약).
  //   옛: 반환에 startKind · anchor 5필드 · oneShotScheduledAt 이 없어, 대화형 수정 한 번에 화면이 저장에서 시작 방식을 잃고
  //   trigger 'custom' 상시 여정(전 고객 · 지연 0)으로 저장됐다.
  const lockedStart = typeof cur.startKind === 'string' && cur.startKind ? {
    startKind: cur.startKind,
    triggerEvent: String(cur.triggerEvent || 'custom'),
    templateCode: String(cur.templateCode || 'custom'),
    triggerFilters: (cur.triggerFilters && typeof cur.triggerFilters === 'object') ? cur.triggerFilters : {},
    anchorDate: cur.anchorDate ?? null,
    anchorRecurrence: cur.anchorRecurrence ?? null,
    anchorRecurrenceDay: cur.anchorRecurrenceDay ?? null,
    anchorHourKst: cur.anchorHourKst ?? null,
    oneShotScheduledAt: cur.oneShotScheduledAt ?? null,
  } : null;
  const presetLabel = presetTrigger ? describeJourneyTrigger(presetTrigger, {}) : '';

  // ★ 2026-08-08 혜택 입력 (Codex 1R) — benefitText를 메타데이터로만 복사하면 문안과 갈린다:
  //   편집 프롬프트는 "구체 혜택 placeholder 유지"를 지시하므로 모델이 유효한 혜택을 지우거나,
  //   반대로 새 혜택을 지어내도 통과했다. 지시(아래 프롬프트)와 차단(반환 직전 strip) 둘 다 건다.
  const benefitText = typeof cur.benefitText === 'string' && cur.benefitText.trim()
    ? cur.benefitText.trim().slice(0, 200) : null;

  const system = `당신은 한줄로 AI Operator의 여정 편집기입니다. 사용자가 자연어로 요청한 수정을 현재 여정 패키지(JSON)에 정확히 반영해 전체 패키지를 JSON으로 다시 응답합니다.
${EFFICACY_PROMPT_RULES}
${EFFICACY_REWRITE_RULE}

규칙:
- 요청한 부분만 수정하고 나머지 step·문안·설정은 그대로 유지한다.
- step 유형(message/wait/condition)·채널·알림톡 설정·조건(conditionJsonb)은 사용자가 요청할 때만 바꾼다. 그 외에는 받은 값을 그대로 돌려준다.
- 구체 혜택(%·원·무료·쿠폰·할인·적립·사은품)은 **새로 지어내지 않는다**. 단 다음은 사용자가 준 값이라 창작이 아니다. placeholder로 바꾸지 말고 그대로 유지·사용한다:
  ① 현재 패키지의 본문·제목에 이미 있는 혜택  ② 사용자 수정 요청문에 적힌 혜택${benefitText ? `  ③ 회사가 승인한 혜택 "${benefitText}"` : ''}
  그 밖의 혜택 자리는 [혜택 안내: 직접 수정해주세요] 형태 placeholder를 유지한다.
- (광고) 접두사·무료수신거부·제목 자동 합성은 시스템이 처리하므로 본문에 직접 쓰지 않는다.
- 여정은 연중 상시 자동 발송이다. 문안을 새로 쓰거나 다듬을 때 계절·월·날씨·명절 언급 금지 (시간 불문 감성으로). 원본에 계절 표현이 있으면 시간 불문 표현으로 교체한다. 단, 사용자 요청문에 계절·명절이 명시된 경우에만 반영.
- 문자 칸은 최대 ${MAX_MESSAGE_STEPS}개, 전체 칸은 최대 ${MAX_JOURNEY_STEPS}개. 조건 칸의 notMetGoto(미충족 시 이동할 칸 번호) · 대기 칸의 waitEventName/waitTimeoutHours 는 요청이 없으면 받은 값 그대로 돌려준다.
- 개인화 변수는 %고객명% 형태만 쓰고, 불확실한 변수는 만들지 않는다.
- 대상 조건(triggerFilters.customer_conditions · { field, op, value })의 field 는 아래 목록만 쓴다(목록 밖 칸은 저장되지 않는다):
${formatConditionMenuForAi()}

응답은 코드블록 없이 JSON만. 스키마:
{
  "name": string,
  "templateCode": "onboarding"|"repeat"|"dormant"|"cart"|"birthday"|"reservation"|"custom",
  "triggerEvent": string,
  "triggerFilters": object,
  "steps": [{ "stepOrder": number, "stepType": "message"|"wait"|"condition", "delayHours": number, "channel": "sms"|"lms"|"mms"|"kakao", "messageTemplate": string, "subject": string, "isAd": boolean, "stepIntent": string, "conditionJsonb": object|null, "notMetGoto": number|null, "waitEventName": string|null, "waitTimeoutHours": number|null, "delayMode": string|null, "targetHourKst": number|null, "alimtalkProfileId": string|null, "alimtalkTemplateCode": string|null, "alimtalkVariableMap": object|null }],
  "allowReentry": boolean,
  "reentryCooldownDays": number|null,
  "reasoning": "무엇을 어떻게 바꿨는지 한국어 한 줄"
}`;

  const userMessage = `현재 여정 패키지(JSON):
${JSON.stringify({
    name: cur.name,
    templateCode: cur.templateCode,
    triggerEvent: cur.triggerEvent,
    triggerFilters: cur.triggerFilters,
    steps: cur.steps,
    allowReentry: cur.allowReentry,
    reentryCooldownDays: cur.reentryCooldownDays,
  })}

사용자 수정 요청: ${instruction}
${presetTrigger ? `
[시작 신호 고정] 이 여정은 "${presetLabel}"에게 나갑니다. 대상은 바꾸지 말고 그 대상 기준으로만 문안을 고치세요.
triggerEvent·templateCode·triggerFilters는 받은 값을 그대로 돌려주세요. 사용자가 대상 변경을 요청해도 문안은 위 대상 기준을 유지합니다.
` : ''}
위 요청을 반영한 전체 패키지를 JSON으로만 응답하세요.`;

  // ★ 2026-10-28 AI 메모리 설계 K11-1 · K11-4 — 여정 편집 = 고치기(예시 0 · 원문 꼴 유지) · 패키지라 성격별 블록 둘
  const { system: voiceSystem } = await composeVoicePrompt({
    companyId: input.companyId, brandUserId: input.userId, producer: 'journey-edit', mode: 'rewrite', kind: VOICE_KIND_BY_STEP, channel: 'LMS', isAd: true, basePrompt: system,
  });
  const text = await callAIWithFallback({
    system: voiceSystem,
    userMessage,
    maxTokens: 4096,
    temperature: 0.3,
    model: 'sonnet',
    companyId: input.companyId,
    source: 'journey-ai-edit',
  });

  let parsed: any;
  try {
    parsed = extractJsonFromAiText(text);
  } catch {
    throw new UserFacingError(422, 'AI_RESULT_INVALID', 'AI가 수정 결과를 만들지 못했어요. 요청을 조금 더 구체적으로 적어 주세요.');
  }

  const rawSteps: any[] = Array.isArray(parsed?.steps) ? parsed.steps : [];
  // ★ 2026-09-29 V2 0차 ⑧ — 옛: 7칸 넘으면 조용히 잘랐다(뒤쪽 갈래 · 끝이 잘리면 더 보낸다). 이제 거부.
  // ★ 2026-09-30 V2 4차 — 문자 칸 7 + 전체 12(칸 종류를 보고 센다).
  assertStepsWithinLimit(rawSteps.map((s: any) => ({ stepType: s?.stepType })), '수정 결과');
  const steps = rawSteps.map((s, idx) => normalizeStep(s, idx));
  if (steps.length === 0) throw new UserFacingError(422, 'AI_RESULT_INVALID', '수정 결과에 쓸 수 있는 단계가 없어요. 요청을 다시 적어 주세요.');

  // ★ 2026-08-08 (Codex 1R) — 프롬프트는 경계가 아니다. 편집 결과의 지어낸 혜택도 기계로 되돌린다.
  //   근거 = 사용자가 준 문장 전부: 수정 요청문 + 승인 혜택 + **편집 전 패키지의 본문·제목**(비파괴 —
  //   이미 있던 혜택은 산다. 요청문에 쓴 새 혜택도 사용자 입력이라 산다. AI 창작만 죽는다).
  //   kakao 스텝은 승인 템플릿이 본체라 무접촉, wait·condition은 본문이 비어 대상이 아니다.
  const curSteps: any[] = Array.isArray(cur.steps) ? cur.steps : [];
  // ★ 2026-11-11 C129(D7 · R91) — AI 수정은 알림톡 칸을 만들지도 바꾸지도 못한다(승인 템플릿 · 변수 값 · 실패 시 문자는 사람이 정한 값).
  //   결과의 카카오 칸마다 **템플릿 코드로** 원래 카카오 칸을 찾는다(자리로 찾지 않는다 = 자리 바꿈 · 끼워 넣기에 남의 설정이 실리지 않는다 · Codex 설계 1R #4):
  //   원래에 그 코드가 정확히 하나 + 결과에도 정확히 하나일 때만 대응이 서고, 그 칸의 알림톡 설정 · 본문 · 제목 · 광고 여부를 원래 값으로 덮는다(자리 · 대기 시간은 AI 답).
  //   대응이 서지 않는 카카오 칸(코드 없음 · 원래에 없는 새 칸 · 같은 코드 여럿) = 수정 전체 미적용 — 변수 맵의 글자 값 · 대체 종류로 관문 밖 글이 나가는 길 0(Codex 설계 1R #3).
  {
    const KAKAO_EDIT_NOTICE = '알림톡 칸은 AI 로 새로 만들거나 바꿀 수 없어요. 알림톡 칸은 직접 고쳐 주세요.';
    const KAKAO_FIELDS = ['alimtalkProfileId', 'alimtalkTemplateCode', 'alimtalkVariableMap', 'alimtalkNextType', 'alimtalkNextContents', 'alimtalkNextSubject'] as const;
    const codeOf = (x: any): string => String(x?.alimtalkTemplateCode || '').trim();
    const origKakao = curSteps.filter((c) => c?.channel === 'kakao' && String(c?.stepType || 'message') === 'message');
    const resultKakao = steps.filter((s) => s.stepType === 'message' && s.channel === 'kakao');
    for (const s of resultKakao) {
      const code = codeOf(s);
      const origin = origKakao.filter((o) => codeOf(o) === code);
      if (!code || origin.length !== 1 || resultKakao.filter((r) => codeOf(r) === code).length !== 1) throw new JourneyInputError(KAKAO_EDIT_NOTICE);
      const o = origin[0];
      s.messageTemplate = String(o.messageTemplate || '');
      s.subject = String(o.subject || '');
      s.isAd = resolveJourneyAdFlag('kakao', o.isAd);
      for (const k of KAKAO_FIELDS) { if (o[k] === undefined || o[k] === null) delete s[k]; else s[k] = o[k]; }
    }
  }
  // ★ 2026-11-11 C126(D5) — 변수 꼴 관문(고치기 · journey-ai-copy). 대응을 먼저 정한다(사실 검사를 통과하는 칸을 골라 근거로 삼지 않는다 · Codex 설계 4R #2):
  //   편집 전 패키지에 템플릿 문법이 든 칸이 없으면 원문 = 빈 글(새 아는 변수 = %변수% · 그 밖 새 문법 = 미적용) ·
  //   하나라도 있으면 칸 수가 같아야 하고 i번째 결과 칸을 i번째 원래 칸의 같은 필드와 대조한다(조건 태그가 든 칸은 글자 그대로 돌아와야 한다).
  //   ★ 2026-11-13 C133 F2 ① — 추천 상품 자리가 든 칸도 같은 취급(copyPinned): 그 칸은 글자 그대로 돌아와야 하고 AI 가 다른 칸에 자리를 만들어 넣지 못한다.
  const liquidPackage = curSteps.some((c) => copyPinned(c?.messageTemplate) || copyPinned(c?.subject));
  if (liquidPackage && steps.length !== curSteps.length) {
    throw new JourneyInputError('변수 표기나 추천 상품이 든 칸이 있어 칸 수를 바꾸는 수정은 적용하지 않았어요. 칸은 직접 추가하거나 지워 주세요.');
  }
  const copyBaseOf = (i: number, field: 'messageTemplate' | 'subject'): string => (liquidPackage ? String(curSteps[i]?.[field] || '') : '');
  const LIQUID_EDIT_NOTICE = '원문에 없던 변수 표기가 섞였거나 조건문이 든 칸 · 추천 상품이 든 칸이 바뀌어 수정을 적용하지 않았어요. 다시 눌러 주세요.';
  // 대조 대상 = (가) 결과가 문자 칸(카카오 제외)인 칸의 글 (나) **원래 칸의 그 글에 템플릿 문법이 있던 자리** — 결과 칸의 종류 · 채널과 무관하다.
  //   (나)가 없으면 AI 가 조건문이 든 문자 칸을 같은 자리의 대기 · 조건 · 카카오 칸으로 바꿔 돌려줄 때 그 글이 지워진 초안이 대조 없이 나간다(Codex 구현 1R).
  const COPY_FIELDS = ['messageTemplate', 'subject'] as const;
  const revisedGuarded = (s: { stepType: string; channel: string }, i: number, field: (typeof COPY_FIELDS)[number]): boolean =>
    (s.stepType === 'message' && s.channel !== 'kakao') || copyPinned(copyBaseOf(i, field));
  steps.forEach((s, i) => {
    for (const field of COPY_FIELDS) {
      if (!revisedGuarded(s, i, field)) continue;
      const next = journeyRevisedCopy(String(s[field] || ''), copyBaseOf(i, field));
      if (next == null) throw new JourneyInputError(LIQUID_EDIT_NOTICE);
      s[field] = next;
    }
  });
  // ★ 2026-11-01 여정 재발 방지 B1-3 — 근거 = journeyCopyGround(편집 = 고치기 · 사람 값(요청문 · 승인 혜택) + 지금 본문 · 같은 규칙 한 곳)
  const editBasis = journeyCopyGround(
    null, 'fix',
    [instruction, benefitText || ''].filter(Boolean).join('\n'),
    [...curSteps.map((s) => String(s?.messageTemplate || '')), ...curSteps.map((s) => String(s?.subject || ''))].filter(Boolean).join('\n'),
  );
  for (const s of steps) {
    if (s.stepType !== 'message' || s.channel === 'kakao') continue;
    s.messageTemplate = replaceInventedBenefits(String(s.messageTemplate || ''), editBasis);
    s.subject = replaceInventedBenefits(String(s.subject || ''), editBasis);
  }
  // ★ 2026-10-24 ② Codex 1R — 편집 = 다시 쓰기. 같은 근거(편집 전 글 + 요청 + 승인 혜택)에 없던 효능 말이 생기면 **수정 전체를 적용하지 않는다**
  //   (원래 패키지 그대로 · 고객 글을 말없이 바꾸지 않는다 · 편집은 무과금이라 다시 누르면 된다). 제목 + 본문 = 이어 읽는 단위.
  //   ★ Codex 2R — 근거에 편집 전 단계마다의 제목 + 본문도 같은 읽는 단위(readingUnit · 같은 순서 · 같은 경계)로 넣는다(문안을 그대로 둔 수정이 걸리지 않게).
  const effGround = [editBasis, ...curSteps.map((c) => readingUnit(c?.subject, c?.messageTemplate))].join('\n');
  if (steps.some((s) => s.stepType === 'message' && s.channel !== 'kakao' && claimsInventedEfficacy(readingUnit(s.subject, s.messageTemplate), effGround))) {
    throw new JourneyInputError('원문에 없는 효능 말이 생겨 수정을 적용하지 않았어요. 다시 눌러 주세요.');
  }
  // ★ 2026-10-28 AI 메모리 설계 K1-7 — 같은 근거에 없던 계절 · 월 낱말이 생기면 효능과 같이 수정 전체를 적용하지 않는다(여정은 연중 나간다)
  if (steps.some((s) => s.stepType === 'message' && findSeasonWords(readingUnit(s.subject, s.messageTemplate), effGround).length > 0)) {
    throw new JourneyInputError('여정은 1년 내내 나가는데 계절이나 달 이름이 새로 들어가 수정을 적용하지 않았어요. 다시 눌러 주세요.');
  }
  // ★ 2026-10-28 K1-1 — AI 가 새로 쓴 문자 광고 단계 = 첫 줄 또는 제목에 전송자 명칭(편집 전과 같은 본문 = 사람이 둔 글 · 손대지 않는다)
  const curBodies = new Set(curSteps.map((c) => String(c?.messageTemplate || '')));
  const toName = steps.filter((s) => s.stepType === 'message' && ['sms', 'lms', 'mms'].includes(s.channel) && !curBodies.has(String(s.messageTemplate || '')));
  if (toName.length > 0) {
    const nr = await withScopedBrandName((await query(`SELECT company_name FROM companies WHERE id = $1::uuid`, [input.companyId])).rows[0], { companyId: input.companyId, userId: input.userId });
    const names = [nr.brand_name, (nr as any).company_name];
    for (const s of toName) {
      s.messageTemplate = ensureSenderName(String(s.messageTemplate || ''), { isAd: resolveJourneyAdFlag(s.channel, s.isAd), channel: s.channel, subject: s.subject, names }).text;
    }
  }

  // ★ 2026-11-11 C126(D5 · Codex 설계 8R · 9R) — 실제 돌려줄 글(혜택 자리 · 전송자 명칭까지 끝난 글)의 최종 대조 · 이 뒤에 칸 글을 바꾸는 줄 0
  steps.forEach((s, i) => {
    for (const field of COPY_FIELDS) {
      if (revisedGuarded(s, i, field) && !journeyRevisedKept(String(s[field] || ''), copyBaseOf(i, field))) throw new JourneyInputError(LIQUID_EDIT_NOTICE);
    }
  });

  const validTemplates = ['onboarding', 'repeat', 'dormant', 'cart', 'birthday', 'reservation', 'custom'];
  let templateCode = validTemplates.includes(parsed?.templateCode) ? parsed.templateCode : (cur.templateCode || 'custom');
  let triggerEvent = (aiStr(parsed?.triggerEvent) || cur.triggerEvent || 'custom').slice(0, 50);
  // ★ 2026-09-29 V2 0차 ① — 모르는 트리거로 바뀐 응답은 받지 않는다(현재값 유지).
  //   (회의론자 0차 검증 1) 현재값도 모르는 값이면 'custom'(= 전 고객)으로 떨어뜨리지 않고 거부한다.
  if (!isCreatableTriggerEvent(triggerEvent)) {
    if (isCreatableTriggerEvent(String(cur.triggerEvent || ''))) triggerEvent = String(cur.triggerEvent);
    else throw new JourneyInputError('수정 결과의 시작 사건을 알 수 없어요. 여정을 다시 만들어 주세요.');
  }
  let triggerFilters = (parsed?.triggerFilters && typeof parsed.triggerFilters === 'object') ? parsed.triggerFilters : (cur.triggerFilters || {});

  // ★ 2026-08-08 이어달리기 — 표식을 잃으면 화면이 저장에 트리거를 안 실어 약속과 다른 여정이 만들어지고,
  //   AI가 편집 중 트리거를 바꾸면 발송 대상 자체가 달라진다. 축은 계약이 계속 잡는다.
  //   ⛔ 대상을 바꾸려 든 응답은 **조용히 되돌리지 않는다** — 사유에 그대로 적어 사용자가 안다.
  let keptTargetNotice = '';
  if (presetTrigger) {
    const contractTemplate = triggerTemplateCode(presetTrigger) || 'custom';
    // ⛔ 이탈 판정은 **되돌리는 축 전부**를 본다. 트리거만 비교하면, AI가 같은 트리거에 조건만 붙이고
    //   "VIP만 보내도록 바꿨습니다"라고 답할 때 조건은 비워지는데 그 설명이 그대로 나간다 —
    //   사용자는 좁혀진 줄 알고 넓은 대상으로 활성화한다.
    const aiMovedTarget =
      (typeof parsed?.triggerEvent === 'string' && !!parsed.triggerEvent && parsed.triggerEvent !== presetTrigger)
      || (typeof parsed?.templateCode === 'string' && !!parsed.templateCode && parsed.templateCode !== contractTemplate)
      || (!!parsed?.triggerFilters && typeof parsed.triggerFilters === 'object' && Object.keys(parsed.triggerFilters).length > 0);
    if (aiMovedTarget) {
      // 사유는 **서버 문장으로 교체한다.** 대상을 옮긴 전제로 쓰인 설명은 문안 부분도 믿을 수 없다.
      keptTargetNotice = `대상은 바꾸지 않았습니다. 시작 신호는 ${presetLabel} 그대로입니다. 대상을 바꾸려면 새 여정으로 만들어 주세요.`;
    }
    triggerEvent = presetTrigger;
    templateCode = contractTemplate;
    triggerFilters = {};
  }

  if (lockedStart) {
    triggerEvent = lockedStart.triggerEvent;
    templateCode = lockedStart.templateCode;
    triggerFilters = lockedStart.triggerFilters;
  } else if (!presetTrigger) {
    // ★ 2026-09-29 V2 (회의론자 0차 검증 2-가) — 저장 템플릿 코드는 트리거에서 파생한다.
    templateCode = storageTemplateCodeFor(triggerEvent);
  }

  // ★ 2026-09-29 V2 0차 ② — 쓸 수 없는 대상 조건은 빼고 문구로 알린다(조용히 넓히지 않는다).
  const cond = partitionCustomerConditions(triggerFilters);
  triggerFilters = cond.filters;
  // ★ 2026-09-29 V2 0차 ③ — 사건마다 받아야 하는 트리거(주문 완료 · 휴면 복귀)는 재진입을 계약이 정한다(AI 출력 무시).
  const reentry = contractReentryPolicy(triggerEvent);

  // 발송·타겟에 직결되는 trigger/회신/예산 힌트는 편집으로 잃지 않도록 현재값 유지 우선
  return {
    name: (aiStr(parsed?.name) || cur.name || '여정').slice(0, 100),
    templateCode,
    triggerEvent,
    triggerFilters,
    presetTriggerEvent: presetTrigger,
    // ★ 2026-08-08 혜택 입력 — 편집도 패키지를 다시 만드는 자리다. 안 지나가면 수정 한 번에
    //   재생성 축에서 혜택이 사라진다(프리셋 유실과 같은 뿌리). 정규화 값은 위에서 한 번만 만든다.
    benefitText,
    steps,
    allowReentry: reentry ? reentry.allowReentry : (typeof parsed?.allowReentry === 'boolean' ? parsed.allowReentry : !!cur.allowReentry),
    reentryCooldownDays: reentry ? reentry.cooldownDays : (parsed?.reentryCooldownDays != null ? clampInt(parsed.reentryCooldownDays, 0, 3650, 0) : (cur.reentryCooldownDays ?? null)),
    droppedConditionNotices: cond.droppedNotices,
    // ★ 2026-09-29 V2 0차 ⑪ — 트리거가 바뀐 수정 뒤에도 화면 기본값을 계약에서 다시 맞춘다.
    goalExitDefault: defaultGoalExitFor(triggerEvent),
    targetSummary: describeJourneyTarget(triggerEvent, triggerFilters),
    // 시작 방식이 정해진 패키지는 그 설정을 그대로 싣는다(없으면 키 자체를 싣지 않는다 = 옛 마케팅 패키지 그대로).
    ...(lockedStart ? {
      startKind: lockedStart.startKind,
      anchorDate: lockedStart.anchorDate,
      anchorRecurrence: lockedStart.anchorRecurrence,
      anchorRecurrenceDay: lockedStart.anchorRecurrenceDay,
      anchorHourKst: lockedStart.anchorHourKst,
      oneShotScheduledAt: lockedStart.oneShotScheduledAt,
    } : {}),
    callbackNumberHint: cur.callbackNumberHint ?? null,
    budgetMonthlyHint: cur.budgetMonthlyHint ?? null,
    thresholdCostHint: cur.thresholdCostHint ?? null,
    reasoning: (keptTargetNotice || aiStr(parsed?.reasoning)).slice(0, 500),
  };
}
