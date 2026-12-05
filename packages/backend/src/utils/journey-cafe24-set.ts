/**
 * ★ 2026-12-05 C178 빠른 시작 「카페24 주문 알림 세트」(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-12 · D4).
 *
 * 한 번 누르면 여섯 여정을 꺼진 채(초안)로 만든다 — 가입 확인 · 입금 안내 · 결제 완료 · 교환 절차 안내(알림톡 넷)
 *   · 환불 재구매(7일 대기 · 문자) · 관심 고객 재입고(문자). 저장 = 여정 행을 만드는 CT 한 곳(createJourneyFromTemplate · 회신번호 · 트리거 판정 그대로).
 * 알림톡 넷 = 칸에 템플릿 코드가 없다(카카오 승인 전) → 켜기 관문이 템플릿을 고를 때까지 막는다 · 화면은 템플릿 문안 초안을 등록 창에 채운다.
 * 문자 둘 = 문안 초안([…적어 주세요] 자리 = 켜기 전 판정이 고칠 때까지 막는다) · 사건 값 = {{ event.* }}(진입 사건 속성).
 * 같은 이름 · 같은 시작 사건의 보관 안 된 여정이 있으면 그 하나는 건너뛴다(두 번 눌러도 여섯 그대로).
 * 잠금 = 카페24 연동 행 없음(CAFE24_MALL_LOCK_REASON · 트리거 잠금과 같은 사유) · DB 시작 사건 목록(CHECK)이 새 트리거를 받기 전 = 503.
 */
import { query } from '../config/database';
import { createJourneyFromTemplate, type JourneyTemplateCode } from './journey-builder';
import { listJourneyCallbackNumbers, defaultCallbackOf } from './journey-draft-save';
import { JourneyInputError } from './journey-step-limits';
import { dbAcceptsTriggerEvent, JourneyMigrationPendingError } from './journey-trigger-db';
import { getCompanyJourneyFacts } from './company-data-profile';
import { CAFE24_MALL_LOCK_REASON } from './journey-trigger-capability';

export interface Cafe24SetItem {
  key: string;
  name: string;
  triggerEvent: string;
  templateCode: JourneyTemplateCode;
  channel: 'kakao' | 'lms';
  delayHours: number;
  subject?: string;
  message: string;
}

/** 알림톡 문안 = 카카오 템플릿 변수 #{…}(이름 = 카탈로그 사건 값 이름 · 고르는 화면이 같은 이름으로 잇는다) · 정보성(광고 문구 0) */
export const CAFE24_ORDER_SET: Cafe24SetItem[] = [
  {
    key: 'signup', name: '카페24 가입 확인', triggerEvent: 'custom_member_joined', templateCode: 'custom', channel: 'kakao', delayHours: 0,
    message: '#{고객명}님, 회원가입이 완료되었습니다.\n\n가입해 주셔서 감사합니다.\n주문 · 배송 소식은 이 채널로 안내해 드릴게요.',
  },
  {
    key: 'deposit', name: '카페24 입금 안내', triggerEvent: 'custom_order_deposit_pending', templateCode: 'cart', channel: 'kakao', delayHours: 0,
    message: '#{고객명}님, 주문이 접수되었습니다.\n아래 계좌로 입금해 주시면 결제가 완료됩니다.\n\n▶ 주문번호: #{주문번호}\n▶ 상품명: #{상품명}\n▶ 결제금액: #{결제금액}원\n▶ 입금 계좌: #{은행} #{계좌번호}\n▶ 예금주: #{예금주}\n▶ 입금자명: #{입금자명}',
  },
  {
    key: 'paid', name: '카페24 주문 · 결제 완료', triggerEvent: 'custom_order_paid', templateCode: 'cart', channel: 'kakao', delayHours: 0,
    message: '#{고객명}님, 주문 결제가 완료되었습니다.\n\n▶ 주문번호: #{주문번호}\n▶ 상품명: #{상품명}\n▶ 결제금액: #{결제금액}원\n▶ 결제수단: #{결제수단}\n\n상품을 준비해 보내 드릴게요.',
  },
  {
    key: 'return_request', name: '카페24 교환 절차 안내', triggerEvent: 'custom_order_return_requested', templateCode: 'cart', channel: 'kakao', delayHours: 0,
    message: '#{고객명}님, 반품 신청이 접수되었습니다.\n\n▶ 주문번호: #{주문번호}\n▶ 상품명: #{상품명}\n\n교환을 원하시면 아래 절차로 진행해 주세요.\n[교환 절차를 직접 적어 주세요]',
  },
  {
    key: 'refunded', name: '카페24 환불 뒤 재구매', triggerEvent: 'custom_order_refunded', templateCode: 'cart', channel: 'lms', delayHours: 7 * 24,
    subject: '다시 찾아 주시길 기다려요',
    message: '%고객명%님, 지난번 주문은 아쉬우셨죠.\n\n다시 찾아 주시면 [혜택을 직접 적어 주세요]\n\n쇼핑하러 가기 [쇼핑몰 URL 입력]',
  },
  {
    key: 'restock_interest', name: '카페24 관심 상품 재입고', triggerEvent: 'custom_restock_interest', templateCode: 'cart', channel: 'lms', delayHours: 0,
    subject: '관심 상품이 다시 들어왔어요',
    message: '%고객명%님, 보셨던 {{ event.product_name }} 상품이 다시 들어왔어요.\n\n수량이 많지 않으니 서둘러 확인해 보세요.\n{{ event.product_url }}',
  },
];

export interface Cafe24SetResult {
  created: Array<{ key: string; journeyId: string; name: string; channel: 'kakao' | 'lms' }>;
  skipped: string[];
  /** 알림톡 넷의 템플릿 문안 초안(만든 것 · 건너뛴 것 모두 · 화면이 등록 창에 채운다) */
  templateDrafts: Array<{ key: string; name: string; message: string }>;
}

export async function createCafe24OrderSet(companyId: string, userId: string): Promise<Cafe24SetResult> {
  if (!(await getCompanyJourneyFacts(companyId)).hasCafe24Mall) throw new JourneyInputError(CAFE24_MALL_LOCK_REASON);
  for (const t of new Set(CAFE24_ORDER_SET.map((x) => x.triggerEvent))) {
    if (!(await dbAcceptsTriggerEvent(t))) {
      throw new JourneyMigrationPendingError('카페24 주문 알림을 받을 준비가 아직 안 됐어요. 운영자에게 여정 시작 사건 목록 갱신(DB 마이그레이션)을 요청해 주세요.');
    }
  }
  const numbers = await listJourneyCallbackNumbers(companyId);
  const callbackNumber = defaultCallbackOf(numbers);
  if (!callbackNumber) throw new JourneyInputError(numbers.length === 0 ? '회신번호를 먼저 등록해 주세요.' : '보낼 회신번호를 먼저 골라 주세요.');

  const have = await query(
    `SELECT name, trigger_event FROM journeys WHERE company_id = $1::uuid AND archived_at IS NULL AND name = ANY($2::text[])`,
    [companyId, CAFE24_ORDER_SET.map((x) => x.name)],
  );
  const exists = new Set(have.rows.map((r: any) => `${r.name}\u0000${r.trigger_event}`));
  const out: Cafe24SetResult = {
    created: [], skipped: [],
    templateDrafts: CAFE24_ORDER_SET.filter((x) => x.channel === 'kakao').map((x) => ({ key: x.key, name: x.name, message: x.message })),
  };
  for (const it of CAFE24_ORDER_SET) {
    if (exists.has(`${it.name}\u0000${it.triggerEvent}`)) { out.skipped.push(it.key); continue; }
    const { journeyId } = await createJourneyFromTemplate({
      companyId,
      createdBy: userId,
      templateCode: it.templateCode,
      name: it.name,
      callbackNumber,
      callbackMode: 'fixed',
      triggerEvent: it.triggerEvent,
      triggerFilters: {},
      allowReentry: true,
      reentryCooldownDays: 0,
      steps: [{
        stepOrder: 1, stepType: 'message', delayHours: it.delayHours, channel: it.channel,
        messageTemplate: it.message, subject: it.subject || '', isAd: it.channel !== 'kakao',
      }] as any,
    });
    out.created.push({ key: it.key, journeyId, name: it.name, channel: it.channel });
  }
  return out;
}
