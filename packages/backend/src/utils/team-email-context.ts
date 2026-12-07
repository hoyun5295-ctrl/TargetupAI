/**
 * ★ 2026-12-06 CT: Team 한줄로 서윤(이메일) 다리 읽기 문(설계서 team-hanjullo docs/design.md §26-5 0-1) — 토큰 없음 · 차감 0.
 *
 *   emailContextRead   = 메일 준비(회사 메일 연결 · 보내는 이름 · 메일 받을 수 있는 고객 수) · 메일 주소 · 명단 = 답에 0
 *   emailTemplatesRead = 등록부의 메일 판(GET /email/templates) + 자사몰 연동 목록(26-4 다리 문과 같은 꼴)
 *   emailPreviewRead   = 메일 판 미리보기(GET /email/templates/preview)
 *   emailQuoteRead     = 메일 판 견적(POST /email/templates/quote · 재료 판정 = 만들기와 같은 함수)
 * 요금제 문 = 지금 메일 문 그대로(produceDoor 'email' = ensureEmailAccess ⑩).
 */
import { callHandler, produceDoor, withBase } from './team-produce';
import { getPublicBaseUrl } from './email-tracking';
import type { BridgeUser, CapturedReply } from './reply-capture';
import type { ReadReply } from './team-msg-reads';
import { emailHandlers } from '../routes/email';
import { mallProductHandlers } from '../routes/mall-products';
import { isSmtpConfigured } from './company-smtp-client';
import { resolveEmailSender, countCustomerEmailRecipients } from './email-channel';

const replyOf = (r: CapturedReply): ReadReply => ({ status: r.status, body: r.body ?? { success: false, error: '한줄로AI 에서 처리하지 못했어요.' } });

async function emailGate(user: BridgeUser): Promise<ReadReply | null> {
  const door = await produceDoor(user, 'email');
  return door ? { status: door.status, body: { success: false, code: door.code, error: door.message } } : null;
}

export async function emailContextRead(user: BridgeUser): Promise<ReadReply> {
  const gate = await emailGate(user);
  if (gate) return gate;
  const [connected, sender, recipients] = await Promise.all([
    isSmtpConfigured(user.companyId),
    resolveEmailSender(user.companyId, null),
    countCustomerEmailRecipients(user.companyId),
  ]);
  return { status: 200, body: { success: true, smtp_connected: connected, sender_name: sender.name, has_sender_email: !!sender.email, recipient_count: recipients } };
}

export async function emailTemplatesRead(user: BridgeUser): Promise<ReadReply> {
  const gate = await emailGate(user);
  if (gate) return gate;
  const t = await callHandler(emailHandlers.templates, user, {});
  if (t.status !== 200) return replyOf(t);
  const p = await callHandler(mallProductHandlers.providers, user, {});
  return { status: 200, body: { ...t.body, providers: p.status === 200 && Array.isArray(p.body?.providers) ? p.body.providers : [], ...(p.status !== 200 ? { providers_failed: true } : {}) } };
}

export async function emailPreviewRead(user: BridgeUser, q: { key: string; age: string }): Promise<ReadReply> {
  const gate = await emailGate(user);
  if (gate) return gate;
  const r = await callHandler(emailHandlers.templatePreview, user, {}, { query: { key: q.key, age: q.age } });
  if (r.status !== 200 || typeof r.body?.html !== 'string') return replyOf(r);
  return { status: 200, body: { success: true, html: withBase(r.body.html, getPublicBaseUrl()) } };
}

export async function emailQuoteRead(user: BridgeUser, body: { key: unknown; input: unknown; stage?: unknown }): Promise<ReadReply> {
  const gate = await emailGate(user);
  if (gate) return gate;
  return replyOf(await callHandler(emailHandlers.templateQuote, user, { key: body.key, input: body.input, ...(body.stage === 'material' ? { stage: 'material' } : {}) }));
}
