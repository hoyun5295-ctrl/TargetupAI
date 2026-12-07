/**
 * dm-recipient-link.ts — 이벤트 DM 링크 식 한 곳(★ 1206 §26-5 C-3 · 순수 · DB 0)
 *
 * DM 문자 발송(routes/dm.ts) · 시험 발송 · 메일 개인 링크(email-channel · 템플릿 메일 렌더)가 같이 부른다.
 * 옛 routes/dm.ts 식을 글자 그대로 옮겼다(같은 입력 = 같은 주소).
 * 순수 파일로 둔 까닭 = 메일 렌더러가 DB 없이 돌아야 한다(dm-recipient-token 은 DB 연결을 연다).
 */
export type DmLinkKind = { token: string; shortCode?: string } | 'test' | 'public';

export function dmRecipientLink(dmCode: string, kind: DmLinkKind): string {
  const baseUrl = process.env.HANJUL_BASE_URL || 'https://hanjul.ai';
  if (kind === 'test') return `${baseUrl}/api/dm/v/dm-${dmCode}?p=test`;
  if (kind === 'public') return `${baseUrl}/api/dm/v/dm-${dmCode}`;
  // 단축 = env 설정 + 그 토큰의 짧은 코드가 있을 때만(SMS 바이트 절감) · 없으면 긴 링크(메일 = 늘 긴 링크)
  const shortBase = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
  const sc = shortBase ? kind.shortCode : undefined;
  return sc ? `${shortBase}/${sc}` : `${baseUrl}/api/dm/v/dm-${dmCode}?r=${kind.token || ''}`;
}
