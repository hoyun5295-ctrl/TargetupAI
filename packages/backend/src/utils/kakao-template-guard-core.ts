import { kakaoSendStateView } from './kakao-template-state';

/**
 * ★ CT-87 코어: 카카오 템플릿 활성상태 발송 판정 — 순수 (DB import 0, 테스트 전용 분리)
 *   DB 헬퍼는 kakao-template-guard.ts (이 파일을 재노출). 판정 원칙은 그 파일 머리주석 참조.
 */

export interface KakaoTemplateSendableDecision {
  sendable: boolean;
  /** 차단 시 사용자 노출 사유 (자연어) */
  reason?: string;
  /** 차단 시 기계 식별 코드 */
  code?: 'TEMPLATE_INACTIVE' | 'TEMPLATE_STOPPED' | 'TEMPLATE_DELETED';
}

/**
 * 진짜 카카오 템플릿 코드가 아닌 IMC 내부 키(Tmp · Tmo · Tmq 등 Tm 으로 시작)인가 — 판정 한 곳(★2026-11-27 비토 템플릿 자동 연결).
 *   검수 진입 뒤 IMC 가 진짜 코드(B_…)를 주기 전까지 template_code 에 내부 키가 남는다(kakao-template-sync.ts 머리주석).
 *   고객 행은 진짜 코드로 오므로 내부 키는 발송 연결 대상이 아니다. SQL 쪽 같은 판정(LIKE 'Tm%')은 kakao-template-sync.ts 스캔 한 곳.
 */
export function isImcInternalTemplateKey(code: string): boolean {
  return code.startsWith('Tm');
}

/**
 * IMC 템플릿 활성상태 기반 발송 가능 판정 — 순수 함수 · ★ 2026-12-01 C170 B = 판정 CT(kakao-template-state.ts:kakaoSendStateView)의 거울.
 *   부르는 자리 다섯(캠페인 셋 · 자동발송 · 여정 칸)은 그대로. 막을지는 CT 표의 blocksSend 하나가 정한다
 *   (1단계 = 전부 보냄 = 지금 운영과 같음 · M-1 실측 뒤 설계서 §8-1 결정으로 표의 칸만 바꾼다).
 *   옛 R · S · D 막음은 운영에 칸이 없어 한 번도 돈 적이 없다(칸을 더한 뒤 M-1 없이 살아나지 않게 CT 표로 옮김).
 */
export function decideKakaoTemplateSendable(
  imcTemplateStatus: string | null | undefined
): KakaoTemplateSendableDecision {
  const v = kakaoSendStateView({ imc_template_status: imcTemplateStatus ?? null });
  if (!v || !v.blocksSend) return { sendable: true };
  return { sendable: false, code: v.code === 'stopped' ? 'TEMPLATE_STOPPED' : 'TEMPLATE_INACTIVE', reason: v.reason };
}
