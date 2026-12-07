/**
 * ★ 2026-12-06 CT: Team 한줄로 메시징 한결 자료 묶음(설계서 team-hanjullo docs/design.md §26-3 E-0 · 다리 읽기 문 /v1/msg/context).
 *
 * 화면 라우트 처리 함수를 그 회사 계정으로 차례로 부르고(26-2 ② · 몸 0줄 변화) 고른 칸만 담는다(칸 목록 = 아래 묶음 함수 하나씩 · 밖 칸 0).
 * 전화번호 · 메일 · 고객 행 · 회신번호 칸 0(26-1 ⑨) · 처리 함수 하나가 거절 · 실패하면 그 묶음만 「불러오지 못함」 · 차감 0 · 쓰기 0.
 */
import { prepareFieldMappings, getOpt080Number } from './messageUtils';
import { STEP0_VAR_NAMES } from './var-tokens';
import { senderListDoor } from './team-funds-sender';
import { callHandler } from './team-produce';
import type { BridgeUser, CapturedReply } from './reply-capture';
import { alimtalkHandlers } from '../routes/alimtalk';
import { analysisHandlers } from '../routes/analysis';
import { spamFilterHandlers } from '../routes/spam-filter';
import { CAMPAIGN_PURPOSES } from './campaign-purpose';

/** 목적 목록(J-1 사전 · 한결이 고르는 목적 키 · 새 템플릿 카테고리 = codes 만 · DB 0) */
export function purposeList() {
  return CAMPAIGN_PURPOSES.map((p) => ({ key: p.key, name: p.name, group: p.group, kind: p.kind, codes: [...p.codes], data: [...(p.data ?? [])] }));
}

/** 변수 목록 상한(자료 문 답에만) · 최근 스팸 검사 수 */
export const MSG_CONTEXT_VARS_MAX = 100;
export const MSG_CONTEXT_SPAM_MAX = 5;
export const MSG_CONTEXT_FAILED = '불러오지 못함';

export type Bundle<T> = { ok: true; data: T } | { ok: false; note: string };

async function bundle<T>(name: string, fn: () => Promise<T>): Promise<Bundle<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err: any) {
    console.warn(`[team-msg-context] ${name} 불러오기 실패`, err?.message || err);
    return { ok: false, note: MSG_CONTEXT_FAILED };
  }
}

function okBody(r: CapturedReply): any {
  if (r.status >= 400 || r.body === undefined) throw new Error(`HTTP_${r.status}`);
  return r.body;
}

const APPROVED = new Set(['APPROVED', 'APR', 'A']);
const countBy = <T>(rows: T[], key: (x: T) => string): Record<string, number> =>
  rows.reduce<Record<string, number>>((acc, x) => { const k = key(x); acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});

export async function msgContext(user: BridgeUser) {
  const [vars, sender, kakaoProfiles, kakaoTemplates, brandTemplates, bestTimes, spamTests] = await Promise.all([
    bundle('변수 목록', async () => ({
      customer: Object.keys(await prepareFieldMappings(user.companyId)).slice(0, MSG_CONTEXT_VARS_MAX),
      addressBookOnly: [...STEP0_VAR_NAMES],
    })),
    bundle('발신 준비', async () => {
      const r = await senderListDoor(user);
      if (r.status >= 400) throw new Error(`HTTP_${r.status}`);
      const regs: any[] = (r.body as any)?.registrations ?? [];
      return { registrationsByStatus: countBy(regs, (x) => String(x?.status ?? '')), has080: !!(await getOpt080Number(user.userId, user.companyId)) };
    }),
    bundle('카카오 프로필', async () => {
      const b = okBody(await callHandler(alimtalkHandlers.senders, user, {}));
      // id = 새 템플릿 등록(J-3 · POST /templates 의 profileId)에 고를 자리
      return (Array.isArray(b.profiles) ? b.profiles : []).map((p: any) => ({
        id: String(p?.id ?? ''), name: String(p?.profile_name ?? ''), state: p?.state_view?.label ?? null, sendable: p?.state_view?.code === 'normal',
      }));
    }),
    bundle('알림톡 템플릿', async () => {
      const b = okBody(await callHandler(alimtalkHandlers.templates, user, {}));
      const ok = (Array.isArray(b.templates) ? b.templates : [])
        .filter((t: any) => APPROVED.has(String(t?.status ?? '').toUpperCase()) && (!t?.state_view || t.state_view.code === 'normal'));
      return { approvedSendableByCategory: countBy(ok, (t: any) => String(t?.category || '미분류')) };
    }),
    bundle('브랜드메시지 템플릿', async () => {
      const b = okBody(await callHandler(alimtalkHandlers.brandTemplates, user, {}));
      return { active: (Array.isArray(b.templates) ? b.templates : []).filter((t: any) => String(t?.status ?? '').toUpperCase() === 'ACTIVE').length };
    }),
    bundle('성공률이 높았던 때', async () => {
      const b = okBody(await callHandler(analysisHandlers.preview, user, {}));
      if (!b.analysisLevel || b.analysisLevel === 'none') return { available: false as const, note: '자료 없음' };
      const t = b.teaser ?? {};
      return { available: true as const, bestTimeSlot: t.bestTimeSlot ?? null, bestDayOfWeek: t.bestDayOfWeek ?? null, avgSuccessRate: t.avgSuccessRate ?? null };
    }),
    bundle('최근 스팸 검사', async () => {
      const b = okBody(await callHandler(spamFilterHandlers.tests, user, {}));
      return (Array.isArray(b.tests) ? b.tests : []).slice(0, MSG_CONTEXT_SPAM_MAX).map((t: any) => ({
        at: t?.created_at ?? null, status: t?.status ?? null,
        sms: t?.message_content_sms ?? null, lms: t?.message_content_lms ?? null,
        results: (Array.isArray(t?.results) ? t.results : []).map((r: any) => ({ carrier: r?.carrier ?? null, received: r?.received === true, result: r?.result ?? null })),
      }));
    }),
  ]);
  return { vars, sender, kakaoProfiles, kakaoTemplates, brandTemplates, bestTimes, spamTests, purposes: purposeList() };
}
