/**
 * KakaoStateChip — 알림톡 템플릿의 카카오 쪽 상태 칩(★ 2026-12-01 C170 B · 설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md §3-B)
 *
 * 판정 · 글자 · 색 = 서버 state_view(kakao-template-state.ts kakaoSendStateView) 그대로. 화면은 그리기만 한다.
 *   정상 · 모름(null) = 칩 없음(검수 상태 칩이 이미 있다) · 그 밖 = 글자 칩 + 마우스를 올리면 이유.
 */
import StatusPill from '../console/StatusPill';
import type { KakaoStateView } from '../../lib/alimtalk-catalog';

/** 서버 tone → 칩 색(템플릿 칩 · 발신프로필 상태 칸 공용 · ★ C175 B 확인 전 = muted 회색) */
export const KAKAO_STATE_PILL_TONE = { ok: 'green', warn: 'amber', danger: 'rose', muted: 'neutral' } as const;

export default function KakaoStateChip({ view }: { view?: KakaoStateView | null }) {
  if (!view || view.code === 'normal') return null;
  return <StatusPill label={view.label} tone={KAKAO_STATE_PILL_TONE[view.tone] ?? 'neutral'} title={view.reason} />;
}
