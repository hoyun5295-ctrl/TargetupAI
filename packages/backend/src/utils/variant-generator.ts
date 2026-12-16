/**
 * CT-61: A/B Variant Generator — D211+ Phase A 3번 (2026-05-23 Harold 명시)
 *
 * 본질: A/B variant 자동 생성 (AI 보조)
 *   - 옛 message_template 기준 톤 다양화 (감성/실용/캐주얼 3 영역)
 *   - 옛 winner 영역 기준 재생성 모드 (winner 메시지 패턴 학습)
 *   - 회사 admin 명시 적용 의무 (자동 적용 X — AI 영구 원칙)
 *
 * 영구 룰 정합:
 *   - feedback_ai_no_arbitrary_benefit: 구체 혜택 임의 작성 X — [혜택 안내 — 직접 수정해주세요] placeholder 보존
 *   - feedback_ai_operator_model_isolation: model:'sonnet' (D209+ 정합)
 *   - 회사 격리 (companyId 의무)
 *   - 변환 후 회사 admin 검토 + 명시 저장 의무 (자동 저장 X)
 *
 * 사용처:
 *   - POST /operator/journeys/steps/:stepId/variants/auto-generate
 *   - JourneyVariantsEditor 안 "AI 자동 생성" 버튼
 */

import { callAIWithFallback } from '../services/ai';
import { composeVoicePrompt } from './brand-voice-prompt';
import { resolveCopyIntent } from './copy-content-type';
import { UserFacingError } from './http-error';
import { getCreditCost } from './ai-credit-calc';
import { runChargedAi, InsufficientCreditError } from './ai-credit';
import { query } from '../config/database';
import { withScopedBrandName } from './brand-scope';
import { sanitizeForSms } from './message-sanitizer';
import { extractJsonFromAiText, aiStr } from './ai-json';
import { rewriteAddsFacts, EFFICACY_REWRITE_RULE } from './copy-benefit-detector';
import { rewriteDropsLinks } from './voice-form-slots';
import { finishMany, copyResponse, type QuickCheck } from './copy-finish';   // ★ 2026-11-01 배포 2 C2 출구 한 곳
import { journeyRevisedCopy, journeyRevisedKept, hasLiquidTags, LIQUID_TAG_NOTICE, RECO_SLOT_NOTICE } from './journey-ai-copy';
import { hasRecoMark } from './reco-slot';   // ★ 2026-11-11 C126 여정 AI 글의 변수 꼴 CT(고치기)

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 외부 노출 인터페이스
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export type VariantTone = '감성적' | '실용적' | '캐주얼';

export interface GeneratedVariant {
  tone: VariantTone;
  messageTemplate: string;
  subject: string | null;
  byteCount: number;
  reasoning: string;
  /** ★ 2026-11-01 배포 2 C2 — 출구(finishCopy) 즉시 검사 */
  check?: QuickCheck;
}

export interface VariantGenerationResult {
  stepId: string;
  baseMessage: string;
  channel: string;
  variants: GeneratedVariant[];
  generatedAt: Date;
  warnings: string[];
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. generateVariantsFromMessage — base 메시지 기준 3 톤 자동 생성
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export async function generateVariantsFromMessage(input: {
  stepId: string;
  companyId: string;
  baseMessage: string;
  channel: 'sms' | 'lms' | 'mms' | 'kakao';
  subject?: string | null;
  isAd?: boolean;
  /** ★ 2026-12-16 C190 그 칸 여정의 작성자(journeys.created_by · 브랜드명 = 그 계정 범위 · 관리자가 눌러도) */
  ownerUserId: string | null;
}): Promise<VariantGenerationResult> {
  const { stepId, companyId, baseMessage, channel } = input;
  const warnings: string[] = [];

  if (!baseMessage || baseMessage.trim().length < 10) {
    return {
      stepId,
      baseMessage,
      channel,
      variants: [],
      generatedAt: new Date(),
      warnings: ['기준 문안이 10자 이상이어야 변형을 만들 수 있어요.'],
    };
  }
  // ★ 2026-11-11 C126(D5) — 조건 태그({% %})가 든 기준 문안은 AI 가 고치지 않는다(갈래마다 받는 사람이 다른 글) · 과금 래퍼 진입 전(AI 호출 0 · 과금 0)
  if (hasLiquidTags(baseMessage)) {
    return { stepId, baseMessage, channel, variants: [], generatedAt: new Date(), warnings: [LIQUID_TAG_NOTICE] };
  }
  // ★ 2026-11-13 C133 F2 ① — 추천 상품 자리가 든 칸은 문안 A/B 를 만들지 않는다(검사 판이 변이 × 후보로 불어난다 · AI 호출 0)
  if (hasRecoMark(baseMessage)) {
    return { stepId, baseMessage, channel, variants: [], generatedAt: new Date(), warnings: [RECO_SLOT_NOTICE] };
  }

  // 회사 정보 (브랜드 톤 + 업종)
  const companyRes = await query(
    `SELECT company_name, business_type, brand_tone FROM companies WHERE id = $1::uuid`,
    [companyId],
  );
  const company: any = await withScopedBrandName(companyRes.rows[0], { companyId, userId: input.ownerUserId });

  // ★ 2026-09-30 프롬프트 점검 WP3 — 자연스러운 한국어로 다시 씀(옛 문장의 "영역" 반복이 결과 말투에 번질 수 있다) ·
  //   사실 보존 목록을 구체화 · 세 변형이 실제로 달라야 한다는 기준 · 출력 형식 통제(머리말 · 마크다운 금지).
  //   사실 보존은 서버가 다시 본다(새 숫자 · 근거 없는 혜택이 생긴 변형은 뺀다 · copy-benefit-detector).
  const system = `당신은 CRM 마케팅 문자 카피라이터입니다.
기준 문안 하나를 받아, 담긴 사실은 그대로 두고 말투만 다른 세 변형(감성적 · 실용적 · 캐주얼)을 씁니다.

지켜야 할 것:
- 사실은 한 글자도 바꾸지 않습니다: 상품명 · 혜택과 그 숫자(%, 원, 쿠폰, 적립, 무료 등) · 날짜와 기간 · 시간 · 장소 · 연락처 · 링크.
- 기준 문안에 없는 숫자 · 기간 · 수량 · 혜택을 새로 쓰지 않습니다("오늘 단 하루", "선착순 100명" 같은 조건도 새로 만들지 않습니다).
${EFFICACY_REWRITE_RULE}
- %이름% 같은 변수와 [혜택 안내: 직접 수정해주세요] 같은 채울 자리는 글자 그대로 둡니다.
- 바꾸는 것은 인사 · 연결 문장 · 마무리 · 문장 리듬입니다. 세 변형은 도입과 마무리가 서로 확실히 달라야 합니다(같은 문장에 낱말만 바꾼 변형은 실패입니다).
- 길이: SMS 90바이트 · LMS · MMS 2000바이트 이내.
- 문자 채널에는 이모지를 쓰지 않습니다. 강조가 필요하면 ★ ▶ ※ 【】 같은 문자 호환 기호만 씁니다.
- (광고) 표기 · 무료수신거부 번호는 시스템이 붙이므로 쓰지 않습니다.

답은 요청한 JSON 하나만 냅니다. 머리말 · 설명 · 코드블록 · 굵은 글씨를 붙이지 않습니다.`;

  const userMessage = `## 회사 정보
- 회사명: ${company.brand_name || company.company_name || '브랜드'}
- 업종: ${company.business_type || '기타'}
- 브랜드 톤: ${company.brand_tone || '친근함'}

## Base 메시지 (채널: ${channel.toUpperCase()})
\`\`\`
${baseMessage}
\`\`\`

## 요청
위 base 메시지를 3가지 톤으로 자연스럽게 재작성해주세요:
1. 감성적: 따뜻하고 공감적인 톤
2. 실용적: 명확하고 정보 중심 톤
3. 캐주얼: 친근하고 가벼운 톤

각 variant는 base와 동일한 정보 + 동일한 혜택 표현을 유지하되 톤만 다르게 표현합니다.

## 출력 형식 (JSON만 응답)
{
  "variants": [
    { "tone": "감성적", "messageTemplate": "본문", "reasoning": "톤 차이 설명" },
    { "tone": "실용적", "messageTemplate": "본문", "reasoning": "톤 차이 설명" },
    { "tone": "캐주얼", "messageTemplate": "본문", "reasoning": "톤 차이 설명" }
  ]
}`;

  try {
    // ★ 2026-10-25 원장 Z4 — 돈 = AI 결과 정산 한 곳: 아래 본문이 끝까지 가면 걷고, 던지면(읽지 못함 등) catch 의 대체 결과 = 0원
    //   (옛: AI 응답 순간 차감 · 대체 결과를 줘도 나갔다) · 바깥 묶음 안이면 걷지 않는다
    const { result: chargedOut } = await runChargedAi({
      companyId: companyId, cost: getCreditCost('variant-generator'), source: 'variant-generator', createdBy: null,
      run: async () => {
        // ★ 2026-10-28 AI 메모리 설계 K11-1 · K11-5 — 변형 3안 = 쓰기 · 목소리 회사 = 톤 칸 줄 대신 가이드라인 톤 · 예시
        const voice = await composeVoicePrompt({
          companyId, brandUserId: input.ownerUserId, producer: 'variant-generator', mode: 'write', kind: resolveCopyIntent({ isAd: true }).kind, channel, isAd: true, basePrompt: system,
        });
        const text = await callAIWithFallback({
          system: voice.voiceLearned ? voice.system.replace(/- 브랜드 톤: [^\n]*\n/, '') : voice.system,
          userMessage,
          maxTokens: 2000,
          temperature: 0.7,
          model: 'sonnet',
          companyId,
          source: 'variant-generator',
        });

        // ★ 2026-09-30 WP4 — 추출은 CT 하나(코드펜스 · 머리말 · 문자열 안 줄바꿈 제어문자까지 처리 · 0630 사고 부류).
        const parsed: any = extractJsonFromAiText(text);
        let droppedFabricated = 0;
        const variants: GeneratedVariant[] = (Array.isArray(parsed?.variants) ? parsed.variants : [])
          .slice(0, 3)
          .map((v: any) => {
            const tone: VariantTone =
              v?.tone === '감성적' || v?.tone === '실용적' || v?.tone === '캐주얼'
                ? v.tone
                : '실용적';
            // ★ 2026-11-11 C126(D5) — 꺼낸 직후: 기준 문안에 없던 아는 고객 변수 = %변수% · 그 밖 새 템플릿 문법이 든 변형 = 빈 글(아래 10자 거름)
            const sanitized = sanitizeForSms(journeyRevisedCopy(aiStr(v?.messageTemplate), baseMessage) ?? '').sanitized.slice(0, 2000);   // ★ 1026 Codex 2R — 글일 때만(객체 = 빈 글 → 아래 10자 거름)
            const byteCount = computeByteCountSafe(sanitized);
            return {
              tone,
              messageTemplate: sanitized,
              subject: input.subject || null,
              byteCount,
              reasoning: typeof v?.reasoning === 'string' ? v.reasoning : '',
            };
          })
          .filter((v: GeneratedVariant) => v.messageTemplate.length >= 10)
          // ★ 2026-09-30 WP2 — 변형은 톤만 바꾼다. 기준 문안에 없던 숫자(기간 · 수량 · 시간)나 혜택 값 · 낱말이 생긴 변형은 뺀다
          //   (프롬프트 "혜택 표현 유지"는 확률적 · 30%가 40%로 바뀐 변형이 A/B 로 발송되면 지어낸 혜택).
          .filter((v: GeneratedVariant) => {
            // ★ 2026-10-24 ② 판정 = rewriteAddsFacts(숫자 ∥ 혜택 ∥ 효능) · ★ 2026-11-01 배포 2 — 기준 문안의 링크가 빠진 변형도(사실 판정 = 생산자 한 곳)
            const bad = rewriteAddsFacts(v.messageTemplate, baseMessage) || rewriteDropsLinks(v.messageTemplate, baseMessage);
            if (bad) droppedFabricated++;
            return !bad;
          })
          // ★ 2026-11-11 C126(D5 · Codex 설계 8R) — 실제 돌려줄 글(글자 정리 뒤)의 최종 대조 · 아래 출구는 글을 바꾸지 않는다
          .filter((v: GeneratedVariant) => journeyRevisedKept(v.messageTemplate, baseMessage));

        // ★ 2026-11-01 배포 2 C2 — 응답 글 = 출구(정산 안 · 검사 + 표식 · 글은 그대로 · 사실 판정 = 위 거름) · 변형마다 즉시 검사
        const fin = await finishMany(variants.map((v) => ({ text: v.messageTemplate, subject: v.subject, before: baseMessage })),
          { companyId, producer: 'variant-generator', mode: 'rewrite', channel, isAd: true });
        variants.forEach((v, i) => {
          const o = copyResponse(fin[i]);
          variants[i] = { ...v, messageTemplate: o.message, subject: o.subject, byteCount: computeByteCountSafe(o.message), check: o.check };
        });

        if (droppedFabricated > 0) {
          warnings.push(`기준 문안에 없던 숫자 · 혜택 · 효능 말이 생기거나 링크가 빠진 변형 ${droppedFabricated}개는 뺐어요.`);
        }
        if (variants.length === 0) {
          warnings.push('만들어진 변형이 없어요. 잠시 뒤 다시 시도해 주세요.');
        }

        // SMS 영역 안 90바이트 초과 영역 경고
        if (channel === 'sms') {
          variants.forEach((v) => {
            if (v.byteCount > 90) {
              warnings.push(`${v.tone} 변형이 ${v.byteCount}바이트라 SMS 90바이트를 넘어요. LMS로 바꾸거나 본문을 줄여 주세요.`);
            }
          });
        }

        return {
          stepId,
          baseMessage,
          channel,
          variants,
          generatedAt: new Date(),
          warnings,
        };
  
      },
      // ★ 1026 Codex 1R — 쓸 결과 = 최종 결과 기준(옛: 늘 참이라 빈 결과에도 걷었다)
      accept: (r) => r.variants.length > 0,
    });
    return chargedOut;
  } catch (err: any) {
    // 잔액 부족 · 원장 쓰기 실패는 대체 결과로 접지 않는다(호출부 402 · 503)
    if (err instanceof InsufficientCreditError || err instanceof UserFacingError) throw err;
    console.error('[VariantGenerator] AI 호출 실패:', err?.message);
    return {
      stepId,
      baseMessage,
      channel,
      variants: [],
      generatedAt: new Date(),
      // ★ 2026-09-30 — 내부 오류 문장(모델명 · 키 이름이 섞일 수 있다)을 화면에 싣지 않는다(서버 로그에만).
      warnings: ['변형을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.'],
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 2. EUC-KR 바이트 계산 (옛 매트릭스 정합 — 한글 2바이트)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function computeByteCountSafe(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    bytes += code > 127 ? 2 : 1;
  }
  return bytes;
}
