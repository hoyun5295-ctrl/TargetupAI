/**
 * ★ 2026-12-21 C199 CT: Team 한줄로 다솜 행사 페이지 다리 읽기 문(설계서 docs/2026-12-21-c199-event-page-studio-design.md §9) — 차감 0 · 쓰기 0.
 *   epLineRead = 한 줄 읽기 처리 함수(POST /api/event-pages/read-line) 그대로 · 썸네일 = 한줄로AI 공개 주소 base 를 붙여 Team 미리보기 칸이 그대로 띄운다.
 * 요금제 문 = 행사 페이지 화면과 같은 판정(라우트 requirePlanFeature('mobile_dm') = produceDoor 'dm').
 * 만들기 = Team 이 열기 링크(한줄로AI /event-page-studio?tpl= · &line=)로 연 사람 계정에서 한다
 *   (다리 쓰기 0 · 시도 원장 종류 추가 0 · 페이지 주인 = 연 사람이라 담당자도 자기 목록에서 본다).
 */
import { callHandler, produceDoor, withBase } from './team-produce';
import { getPublicBaseUrl } from './email-tracking';
import type { BridgeUser } from './reply-capture';
import type { ReadReply } from './team-msg-reads';
import { eventPageHandlers } from '../routes/event-pages';

export async function epLineRead(user: BridgeUser, line: string, biz: unknown): Promise<ReadReply> {
  const door = await produceDoor(user, 'dm');
  if (door) return { status: 403, body: { success: false, code: door.code, error: door.message } };
  const r = await callHandler(eventPageHandlers.readLine, user, { line, biz });
  if (r.status !== 200 || !r.body?.success) return { status: r.status, body: r.body ?? { success: false, error: '한줄로AI 에서 처리하지 못했어요.' } };
  const base = getPublicBaseUrl();
  const recs = Array.isArray(r.body.recs) ? r.body.recs : [];
  return {
    status: 200,
    body: { success: true, facts: r.body.facts, recs: recs.map((t: any) => ({ id: t.id, name: t.name, kind: t.kind, biz: t.biz, thumb: withBase(String(t.thumb ?? ''), base) })) },
  };
}