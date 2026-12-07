/**
 * ★ 2026-12-06 CT: Team 한줄로 다솜(모바일DM) 다리 읽기 문(설계서 team-hanjullo docs/design.md §26-4 0-2) — 토큰 없음 · 차감 0.
 *
 *   dmTemplatesRead = 등록부 처리 함수(GET /dm/templates) + 자사몰 연동 목록 처리 함수(GET /mall-products/providers)
 *   dmPageRead      = 상품 주소 읽기 readBrandPage(같은 회사 · 같은 주소 10분 캐시) · 카드마다 지문 · 사진 식별자
 *   dmFrameRead     = 머리 · 꼬리 처리 함수(GET /dm/brand-frame) · 마케터 = 값 · 다솜 = 빠진 칸 이름만(값 0)
 *   mallSearchRead  = 몰 검색 처리 함수(GET /mall-products/search)
 *   dmQuoteRead     = 템플릿 견적 처리 함수(POST /dm/templates/quote · 재료 판정 = 만들기와 같은 함수)
 *   dmPreviewRead   = 갤러리 미리보기 처리 함수(GET /dm/templates/preview · 한줄로AI 갤러리와 같은 그림)
 * 요금제 문 = 지금 DM 문 그대로(produceDoor 'dm' · 화면 라우트의 requirePlanFeature('mobile_dm') 와 같은 판정).
 * ★ §26-5 상품 주소 · 머리 꼬리 · 몰 검색 = 메일 마법사도 같은 읽기 · channel email = 메일 문(produceDoor 'email' · DM 요금제 없는 메일 회사도)
 */
import { callHandler, produceDoor, withBase } from './team-produce';
import { getPublicBaseUrl } from './email-tracking';
import type { BridgeUser, CapturedReply } from './reply-capture';
import type { ReadReply } from './team-msg-reads';
import { dmHandlers } from '../routes/dm';
import { mallProductHandlers } from '../routes/mall-products';
import { readBrandPage, PageReadError } from './brand-page-reader';
import { frameLabel, type FrameFieldId } from './dm/dm-brand-frame';

const replyOf = (r: CapturedReply): ReadReply => ({ status: r.status, body: r.body ?? { success: false, error: '한줄로AI 에서 처리하지 못했어요.' } });

export type TemplateChannel = 'dm' | 'email';
async function dmGate(user: BridgeUser, channel: TemplateChannel = 'dm'): Promise<ReadReply | null> {
  const door = await produceDoor(user, channel);
  return door ? { status: channel === 'email' ? door.status : 403, body: { success: false, code: door.code, error: door.message } } : null;
}

export async function dmTemplatesRead(user: BridgeUser): Promise<ReadReply> {
  const gate = await dmGate(user);
  if (gate) return gate;
  const t = await callHandler(dmHandlers.templates, user, {});
  if (t.status !== 200) return replyOf(t);
  const p = await callHandler(mallProductHandlers.providers, user, {});
  return { status: 200, body: { ...t.body, providers: p.status === 200 && Array.isArray(p.body?.providers) ? p.body.providers : [], ...(p.status !== 200 ? { providers_failed: true } : {}) } };
}

export async function dmPageRead(user: BridgeUser, url: string, channel: TemplateChannel = 'dm'): Promise<ReadReply> {
  const gate = await dmGate(user, channel);
  if (gate) return gate;
  try {
    const r = await readBrandPage(user.companyId, url);
    return {
      status: 200,
      body: {
        success: true, finalUrl: r.finalUrl, host: r.host,
        cards: r.cards.map((c) => ({ id: c.id, hash: c.hash, title: c.title, text: c.text, periodRaw: c.periodRaw, imageUrl: c.imageUrl, link: c.link })),
      },
    };
  } catch (e) {
    if (e instanceof PageReadError) return { status: e.status, body: { success: false, code: e.code, error: e.message } };
    throw e;
  }
}

export async function dmFrameRead(user: BridgeUser, viewer: 'marketer' | 'agent', channel: TemplateChannel = 'dm'): Promise<ReadReply> {
  const gate = await dmGate(user, channel);
  if (gate) return gate;
  const r = await callHandler(dmHandlers.brandFrameGet, user, {});
  if (r.status !== 200 || viewer === 'marketer') return replyOf(r);
  const missing = Array.isArray(r.body?.missing) ? (r.body.missing as FrameFieldId[]) : [];
  return { status: 200, body: { success: true, missing: missing.map(frameLabel) } };
}

export async function mallSearchRead(user: BridgeUser, q: { provider: string; q: string; limit?: number }, channel: TemplateChannel = 'dm'): Promise<ReadReply> {
  const gate = await dmGate(user, channel);
  if (gate) return gate;
  return replyOf(await callHandler(mallProductHandlers.search, user, {}, { query: { provider: q.provider, q: q.q, ...(q.limit ? { limit: String(q.limit) } : {}) } }));
}

/** 갤러리 · 마법사 미리보기(한줄로AI 갤러리와 같은 처리 함수 · 그림 · 글꼴 = 한줄로AI 공개 주소 기준) */
export async function dmPreviewRead(user: BridgeUser, q: { key: string; age: string }): Promise<ReadReply> {
  const gate = await dmGate(user);
  if (gate) return gate;
  const r = await callHandler(dmHandlers.templatePreview, user, {}, { query: { key: q.key, age: q.age } });
  if (r.status !== 200 || typeof r.body?.html !== 'string') return replyOf(r);
  return { status: 200, body: { success: true, html: withBase(r.body.html, getPublicBaseUrl()) } };
}

export async function dmQuoteRead(user: BridgeUser, body: { key: unknown; input: unknown; stage?: unknown }): Promise<ReadReply> {
  const gate = await dmGate(user);
  if (gate) return gate;
  return replyOf(await callHandler(dmHandlers.templateQuote, user, { key: body.key, input: body.input, ...(body.stage === 'material' ? { stage: 'material' } : {}) }));
}
