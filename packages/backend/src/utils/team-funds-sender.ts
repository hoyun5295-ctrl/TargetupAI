/**
 * ★ 2026-12-03 CT: Team 다리 비용 · 발신번호 문(설계서 team-hanjullo docs/design.md §25-5 H3 · H3b · H4 · §25-6).
 *
 * 판정은 하지 않는다 — 라우트가 등록한 미들웨어 · 처리 함수 줄을 같은 차례로 지난다(utils/reply-capture.ts runChain · §23-3 의 꼴).
 *   입금 요청 = routes/balance.ts 의 [demoBlock, 처리 함수] · 소명 = [처리 함수] · 발신번호 = routes/sender-registration.ts 의 그 줄(authenticate 뒤 칸 전부).
 * 계정 = 부르는 쪽이 utils/team-produce.ts produceAccount 로 고른 계정(Team 켠 회사 · 요청한 팀원의 계정 · 없으면 회사 관리자).
 * 답 = 다리 문 약속 — 성공 = 고른 칸만(입금 요청의 보류 사유 원문 · 서류 저장 이름 · 경로 · 검토자 0) · 실패 = { error: 코드, message: 고객 문장 }(라우트 문장 그대로 · 한국어가 아닌 문장만 고객 문장으로 바꿈).
 * 라우트의 답 · 판정은 바뀌지 않는다(처리 함수에 이름만 붙임).
 */
import { requireCompanyAdmin } from '../middlewares/auth';
import { depositHandlers } from '../routes/balance';
import { senderHandlers, senderUploads } from '../routes/sender-registration';
import { demoBlock } from './demo-company';
import { publicErrorText } from './http-error';
import { requestAs, runChain, type BridgeUser, type CapturedReply } from './reply-capture';

export interface DoorReply { status: number; body: unknown }

const FALLBACK = '한줄로AI 에서 처리하지 못했어요.';
const ADMIN_ONLY = '한줄로AI 업체 관리자 계정만 할 수 있어요.';

/** 라우트 답 → 다리 답 */
export function doorReply(reply: CapturedReply, pick: (body: any) => unknown): DoorReply {
  if (reply.status < 400) {
    if (reply.body === undefined) return { status: 500, body: { error: 'internal', message: FALLBACK } };
    return { status: reply.status, body: pick(reply.body) };
  }
  const b = reply.body ?? {};
  const text = typeof b.error === 'string' ? b.error : b.message;
  return { status: reply.status, body: { error: String(b.code || 'REFUSED'), message: publicErrorText(text, reply.status === 403 ? ADMIN_ONLY : FALLBACK, 'team-door') } };
}

/** 입금 요청 답에서 Team 에 넘길 칸(보류 사유 원문 0 · 금액 = 정수 원) */
export function teamDepositView(b: any): unknown {
  const r = b?.request ?? {};
  const at = r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at;
  return { message: b?.message, reviewRequired: b?.reviewRequired === true, request: { id: r.id, amount: Number(r.amount), depositorName: r.depositor_name, status: r.status, createdAt: at } };
}

/** H3 무통장 입금 요청 */
export async function depositRequestDoor(user: BridgeUser, body: any): Promise<DoorReply> {
  const req = requestAs(user, { amount: body?.amount, depositorName: body?.depositorName });
  return doorReply(await runChain([demoBlock, depositHandlers.request], req), teamDepositView);
}

/** H3b 보류된 입금 요청의 소명 */
export async function depositExplainDoor(user: BridgeUser, id: string, note: unknown): Promise<DoorReply> {
  const req = requestAs(user, { note });
  req.params = { id };
  return doorReply(await runChain([depositHandlers.explain], req), (b) => ({ message: b.message }));
}

const pickManager = (m: any) => ({ id: m.id, manager_name: m.manager_name, manager_phone: m.manager_phone, status: m.status, reject_reason: m.reject_reason, created_at: m.created_at });
const pickRegistration = (r: any) => ({ id: r.id, phone: r.phone, label: r.label, store_name: r.store_name, number_type: r.number_type, status: r.status, reject_reason: r.reject_reason, created_at: r.created_at });

/** H4 목록 = 담당자 · 신청 · 승인된 담당자 있음(라우트 셋을 차례로 · 하나라도 실패면 그 답) */
export async function senderListDoor(user: BridgeUser): Promise<DoorReply> {
  const run = (h: (req: any, res: any) => unknown) => runChain([requireCompanyAdmin, h], requestAs(user, {}));
  const m = await run(senderHandlers.managers);
  if (m.status >= 400) return doorReply(m, () => null);
  const r = await run(senderHandlers.my);
  if (r.status >= 400) return doorReply(r, () => null);
  const h = await run(senderHandlers.hasApprovedManager);
  if (h.status >= 400) return doorReply(h, () => null);
  return {
    status: 200,
    body: { success: true, managers: (m.body?.managers ?? []).map(pickManager), registrations: (r.body?.registrations ?? []).map(pickRegistration), hasApprovedManager: h.body?.hasApprovedManager === true },
  };
}

/**
 * H4 서류를 싣는 두 문(담당자 등록 · 번호 등록 신청) — 다리 요청 그대로(multipart 몸은 라우트의 multer 칸이 읽는다) · 사람 = 고른 계정.
 * 차례 = 라우트 등록 줄 그대로(담당자 = 관리자 → 시연 · 신청 = 시연 → 관리자).
 */
export async function senderUploadDoor(kind: 'manager' | 'register', user: BridgeUser, req: any): Promise<DoorReply> {
  req.user = user;
  const chain = kind === 'manager'
    ? [requireCompanyAdmin, demoBlock, senderUploads.manager, senderHandlers.createManager]
    : [demoBlock, requireCompanyAdmin, senderUploads.documents, senderHandlers.register];
  return doorReply(await runChain(chain, req), () => ({ success: true }));
}

/** H4 기타명의 무선 명의자 본인인증 — 시작 · 끝(답 = 라우트 그대로) */
export async function ownerVerifyDoor(step: 'start' | 'complete', user: BridgeUser, body: any): Promise<DoorReply> {
  const req = requestAs(user, step === 'complete' ? { verificationId: body?.verificationId, result: body?.result, phone: body?.phone } : {});
  return doorReply(await runChain([requireCompanyAdmin, demoBlock, step === 'start' ? senderHandlers.ownerStart : senderHandlers.ownerComplete], req), (b) => b);
}
