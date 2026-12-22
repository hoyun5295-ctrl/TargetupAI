/**
 * 알림톡 발송 공용 패널 (설계서 §6-3-D 기준)
 *
 * 자동발송(AutoSendFormModal) / 직접발송(DirectSendPanel) / 직접타겟발송(TargetSendModal)
 * 3군데에서 공통 import하여 사용하는 컨트롤타워 UI.
 *
 * 구성:
 *  1) 발신프로필 드롭다운 (승인된 것만)
 *  2) 템플릿 드롭다운 (해당 프로필 + 승인된 것만)
 *  3) 변수 매핑 (#{변수} ← 고객 필드 또는 수동값)
 *  4) 부달 발송 타입 (N/S/L/A/B) + A/B일 때 대체 문구
 *  5) 단가 표시 (15원/건)
 *  6) 카톡 말풍선 미리보기
 *
 * 백엔드 INSERT 스펙(QTmsg 매뉴얼):
 *  - msg_type = 'K'
 *  - k_template_code = template.template_code
 *  - k_next_type = 'N'/'S'/'L'/'A'/'B'
 *  - k_next_contents = A/B일 때 대체 문구
 *  - k_button_json = {"name1":"...","type1":"2","url1_1":"..."}
 *  - k_etc_json = {"senderkey":"...","title":"강조형 타이틀"}
 */

import { useEffect, useMemo, useState } from 'react';
import { isApprovedAlimtalkSender, pickableTemplates, sortByKakaoState, type KakaoStateView } from '../../lib/alimtalk-catalog';
import KakaoStateChip from './KakaoStateChip';
import AlimtalkPreview from './AlimtalkPreview';

export interface AlimtalkSenderProfile {
  id: string;
  profile_key: string;
  profile_name: string;
  yellow_id: string | null;
  approval_status: string | null;
  status: string;
}

export interface AlimtalkTemplate {
  id: string;
  template_code: string;
  template_name: string;
  profile_id: string;
  profile_key?: string | null;
  profile_name?: string | null;
  content: string;
  status: string;
  category?: string | null;
  message_type?: string;
  emphasize_type?: string;
  emphasize_title?: string | null;
  emphasize_subtitle?: string | null;
  buttons?: any[];
  security_flag?: boolean;
  /** ★ 2026-12-01 C170 B — 카카오 쪽 상태(서버가 판정 · 칩만 그린다) */
  state_view?: KakaoStateView | null;
  /** ★ 2026-12-22 C201 ⑤ 회사가 숨긴 시각(고르는 화면에서만 빠진다 · lib/alimtalk-catalog pickableTemplates) */
  hidden_at?: string | null;
  created_by?: string | null;
}

export type AlimtalkNextType = 'N' | 'S' | 'L' | 'A' | 'B';

export interface AlimtalkChannelState {
  profileId: string;
  templateCode: string;
  templateId: string;
  variableMap: Record<string, string>;    // #{name} → 실제값 또는 `@@필드키@@`
  nextType: AlimtalkNextType;
  nextContents: string;
  /** ★ D188 (2026-05-21) 영업팀장 신고 #7-(2): LMS 대체 발송(L/B) 시 LMS 제목.
   *   L=LMS 대체(동일 문구) / B=LMS+문구(별도 문구) 모두 LMS = 제목 필수. S/A=SMS / N=대체 안함 = 무관. */
  nextSubject?: string;
  /** ★ 2026-12-22 C201 ② 대체 문자를 보내는 번호(utils/alimtalk-next-from.ts 의 값 · 고르는 창 = FallbackPhoneModal) */
  nextFrom?: string;
}

export interface Props {
  /** 승인된 발신프로필 목록 (호출부에서 필터 또는 전체 전달) */
  senders: AlimtalkSenderProfile[];
  /** 전체 템플릿 목록 (Panel 내부에서 profile + status 필터링) */
  templates: AlimtalkTemplate[];
  /** 고객 필드 목록 — 변수 자동 매핑 드롭다운용 (옵션) */
  customerFieldOptions?: { key: string; label: string }[];
  /** 현재 선택 상태 (제어 컴포넌트) */
  value: AlimtalkChannelState;
  onChange: (v: AlimtalkChannelState) => void;
  /** 템플릿 목록이 비었을 때 안내용 콜백 (선택) */
  onRequestTemplates?: () => void;
  /** ★ D162-4 (2026-05-15) 4차: 첫 수신자 row — 미리보기 치환 모드에서 실제 값으로 치환. (Harold님 명시 정합)
   *   `@@필드키@@` placeholder는 row[필드키] 값으로 치환, 값이 비어 있으면 `{필드키}` 안내. */
  sampleRecipient?: Record<string, any> | null;
}

const EMPTY_STATE: AlimtalkChannelState = {
  profileId: '',
  templateCode: '',
  templateId: '',
  variableMap: {},
  nextType: 'L',
  nextContents: '',
  nextSubject: '',
};

export function createEmptyAlimtalkState(): AlimtalkChannelState {
  return { ...EMPTY_STATE, variableMap: {} };
}

export const NEXT_TYPE_OPTIONS: { value: AlimtalkNextType; label: string; desc: string }[] = [
  // ★ 2026-06-01 (영업팀장 박성용 신고): SMS 대체 계열(S·A:SMS+문구) 제거 — 알림톡 문구가 길어 SMS 대체 부적합.
  // ★ 2026-06-02 (직원 신고): LMS+문구(B) 재추가 — LMS로 대체하되 별도 문구가 필요한 경우. SMS 계열(S·A)은 계속 제외.
  // ★ 2026-07-27: 라벨을 "무엇이 나가는가"로 정정. 옛 'LMS 대체'/'LMS+문구'는 두 선택의 차이가
  //   나가는 문구인지 발송 유형인지 읽히지 않았다. 규칙 원천 = backend utils/alimtalk-fallback.ts.
  { value: 'N', label: '대체 안함', desc: '알림톡 실패 시 아무것도 보내지 않음' },
  { value: 'L', label: '원문 그대로', desc: '알림톡 본문 그대로 LMS로 발송' },
  { value: 'B', label: '대체문안 작성', desc: '직접 작성한 문안으로 LMS 발송' },
];

/**
 * 알림톡 전환재발송 저장 검증 — 호출부(직접발송·타겟발송·자동발송·여정) 공통.
 * 백엔드 CT(utils/alimtalk-fallback.ts)와 같은 규칙·같은 문구. 호출부 인라인 판정 금지.
 */
export function validateAlimtalkChannelState(v: AlimtalkChannelState): string | null {
  // ★ 2026-07-27: 백엔드 normalizeAlimtalkNextType과 같은 정규화 — 공백·소문자·알 수 없는 값 처리가
  //   한쪽만 다르면 "프론트는 통과, 백엔드는 차단"이 생긴다(Codex 3R 지적).
  const raw = String(v.nextType ?? '').trim().toUpperCase();
  const t = (['N', 'S', 'L', 'A', 'B'].includes(raw) ? raw : 'L') as AlimtalkNextType;
  if ((t === 'A' || t === 'B') && !String(v.nextContents || '').trim()) {
    return '대체문안을 직접 작성하도록 선택했습니다. 대체문안을 입력하거나 "원문 그대로 발송"을 선택해주세요.';
  }
  if ((t === 'L' || t === 'B') && !String(v.nextSubject || '').trim()) {
    return 'LMS 대체 발송 시 LMS 제목을 입력해주세요.';
  }
  return null;
}

export const APPROVED_TEMPLATE_STATUSES = new Set(['APPROVED', 'APR', 'A', 'approved']);
// ★ 2026-11-05 C103 — 승인 발신프로필 판정 = lib/alimtalk-catalog 한 곳(칸 값 매핑과 같은 함수) · 상수는 그대로 내보낸다
export { APPROVED_SENDER_STATUSES } from '../../lib/alimtalk-catalog';

/** 템플릿 내용에서 #{...} 변수 추출 */
export function extractVariables(content: string): string[] {
  const matches = content?.match(/#\{[^}]+\}/g) || [];
  return Array.from(new Set(matches));
}

/** ★2026-09-25 승인 템플릿인가 — 발송 창 템플릿 고르기 창과 공용 패널이 같은 판정을 쓴다 */
export function isApprovedAlimtalkTemplate(t: { status?: string | null } | null | undefined): boolean {
  return APPROVED_TEMPLATE_STATUSES.has(String(t?.status || '').toUpperCase());
}

/**
 * ★2026-09-25 알림톡 채널 선택·대체발송 로직 한 벌 — 공용 패널(기본 모양)과 알림톡 발송 창(작업면 모양)이 같이 쓴다.
 *   화면을 새로 짜도 판정·자동 매핑·대체문안 규칙은 여기 하나다(두 벌이 되면 갈라진다).
 */
export function useAlimtalkChannel({
  senders,
  templates,
  customerFieldOptions = [],
  value,
  onChange,
  sampleRecipient,
}: Pick<Props, 'senders' | 'templates' | 'customerFieldOptions' | 'value' | 'onChange' | 'sampleRecipient'>) {
  const [previewMode, setPreviewMode] = useState<'template' | 'filled'>('filled');

  // 승인된 발신프로필만
  const approvedSenders = useMemo(
    () =>
      senders.filter((s) => isApprovedAlimtalkSender(s)),
    [senders],
  );

  // 선택된 프로필 (없으면 첫 번째 자동 선택 유도)
  useEffect(() => {
    if (!value.profileId && approvedSenders.length === 1) {
      onChange({ ...value, profileId: approvedSenders[0].id });
    }
  }, [approvedSenders, value, onChange]);

  // 해당 프로필 + 승인 상태 템플릿만
  // ★ 2026-12-01 C170 B — 카카오 쪽 정상 먼저(대기 다음 · 휴면 · 차단 · 중지 뒤)
  const visibleTemplates = useMemo(
    () =>
      sortByKakaoState(pickableTemplates(templates, value.templateCode).filter(
        (t) =>
          (!value.profileId || t.profile_id === value.profileId) &&
          APPROVED_TEMPLATE_STATUSES.has((t.status || '').toUpperCase()),
      )),
    [templates, value.profileId, value.templateCode],
  );

  const selectedTemplate = useMemo(
    () => visibleTemplates.find((t) => t.template_code === value.templateCode) || null,
    [visibleTemplates, value.templateCode],
  );

  // 템플릿 변경 시 변수 맵 초기화
  // ★ D188 (2026-05-21) 영업팀장 신고 #7-(4): 알림톡 본문 변수 → LMS 대체 본문 자동 동기화.
  //   템플릿 변경 시 selectedTemplate.content의 #{변수}를 nextContents에 자동 복사 (사용자 입력 영역 보존 분기).
  //   사용자가 LMS 대체 본문을 직접 작성한 영역이 있으면 (value.nextContents 비어있지 X) 보존.
  const handleSelectTemplate = (t: AlimtalkTemplate | null) => {
    if (!t) {
      onChange({
        ...value,
        templateCode: '',
        templateId: '',
        variableMap: {},
      });
      return;
    }
    const vars = extractVariables(t.content);
    const next: Record<string, string> = {};
    vars.forEach((v) => {
      // 자동 매핑: #{name} → @@name@@ (고객 필드 자동 치환 placeholder)
      const inner = v.replace(/^#\{|\}$/g, '').trim();
      // ★ 2026-09-25 정확히 같은 칸 이름을 먼저, 없을 때만 라벨(Codex 2R 범위 밖 · 알림톡 창 자동 연결과 같은 뿌리).
      //   한 번에 찾으면 앞쪽의 라벨 일치(name · 라벨 "이름")가 정확한 칸(이름)을 이겨 #{name}·#{이름} 이 같은 값으로 나갔다.
      const fieldKey = (
        customerFieldOptions.find((f) => f.key === inner)
        || customerFieldOptions.find((f) => f.label === inner)
      )?.key;
      next[v] = fieldKey ? `@@${fieldKey}@@` : value.variableMap[v] || '';
    });
    // ★ D188 신규: nextContents 비어있을 때만 본문 변수 그대로 자동 동기화 (사용자 직접 입력 보존).
    const autoNextContents =
      !value.nextContents.trim() && (value.nextType === 'A' || value.nextType === 'B')
        ? t.content
        : value.nextContents;
    onChange({
      ...value,
      templateCode: t.template_code,
      templateId: t.id,
      variableMap: next,
      nextContents: autoNextContents,
    });
  };

  const setProfileId = (id: string) => {
    // 프로필 변경 시 템플릿 리셋 (다른 프로필의 템플릿과 섞이지 않도록)
    onChange({
      ...value,
      profileId: id,
      templateCode: '',
      templateId: '',
      variableMap: {},
    });
  };

  // ★ D162-4 (2026-05-15): setVariable 헬퍼 제거 — 변수 매핑 영역 우측 AlimtalkVariableMappingPanel로 이동.
  //   외부에서 variableMap state를 직접 setting하는 패턴으로 통일. (호출부 onVariableMapChange 직접 호출)

  const setNextType = (t: AlimtalkNextType) => {
    // ★ 2026-07-27: '대체문안 작성'으로 바꾸는 순간 문안이 비어 있으면 알림톡 원문을 편집 출발점으로 넣는다.
    //   빈 화면에서 새로 쓰게 하지 않는다. 이미 작성한 문안은 절대 덮지 않는다(사용자 입력 보존).
    const seedNeeded = (t === 'A' || t === 'B') && !String(value.nextContents || '').trim();
    onChange({
      ...value,
      nextType: t,
      nextContents: seedNeeded ? (selectedTemplate?.content || value.nextContents) : value.nextContents,
    });
  };

  const setNextContents = (v: string) => {
    onChange({ ...value, nextContents: v });
  };

  // ★ D188 (2026-05-21) 영업팀장 신고 #7-(2): LMS 대체 subject setter 신규.
  const setNextSubject = (v: string) => {
    onChange({ ...value, nextSubject: v });
  };

  // ★ 2026-11-11 긴급(접수 1111 박성용) — 종류 · 대체문안 · 제목을 **한 번에** 바꾼다(창에서 고르고 쓴 뒤 [저장] = 한 번의 변경).
  //   위 낱개 setter 는 그릴 때의 value 를 펼쳐 넘기므로 같은 손짓에서 둘 이상 이어 부르면 뒤의 호출이 앞의 변경을 옛 값으로 덮는다.
  //   1105 C107 D-01 창의 [저장]이 셋을 이어 불러 종류 · 문안이 저장되지 않았다(「원문 그대로」 고정 → LMS 제목 요구로 발송 막힘).
  //   창이 넘긴 값 그대로 넣는다(문안 채우기 = 창의 [본문 가져오기] · 필수 판정 = 창의 [저장] 막기와 validateAlimtalkChannelState).
  const setNextAll = (next: { nextType: AlimtalkNextType; nextContents: string; nextSubject: string; nextFrom: string }) => {
    onChange({ ...value, nextType: next.nextType, nextContents: next.nextContents, nextSubject: next.nextSubject, nextFrom: next.nextFrom });
  };

  const requiresNextContents = value.nextType === 'A' || value.nextType === 'B';
  // ★ D188 (2026-05-21) 영업팀장 신고 #7-(2): L(LMS 대체) + B(LMS+문구) 모두 LMS = 제목 필수.
  const requiresNextSubject = value.nextType === 'L' || value.nextType === 'B';

  // 미리보기 렌더: template content에서 변수 치환
  // ★ D162-4 (2026-05-15) 4차: sampleRecipient가 있으면 실제 row 값으로 치환 (Harold님 명시 정합).
  //   `@@필드키@@` placeholder → row[필드키] 값, 비어 있으면 `{필드키}` 안내 + 직접 입력값은 그대로.
  const renderPreview = (text: string | null | undefined): string => {
    if (!text) return '';
    let out = text;
    if (previewMode === 'filled') {
      Object.entries(value.variableMap).forEach(([k, v]) => {
        const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        let replacement: string;
        if (v && v.startsWith('@@') && v.endsWith('@@')) {
          const fieldKey = v.slice(2, -2);
          const sampleVal = sampleRecipient?.[fieldKey];
          replacement =
            sampleVal != null && String(sampleVal).trim() !== ''
              ? String(sampleVal)
              : `{${fieldKey}}`;
        } else if (v) {
          replacement = v;
        } else {
          replacement = k;
        }
        out = out.replace(new RegExp(escaped, 'g'), replacement);
      });
    }
    return out;
  };

  return {
    previewMode, setPreviewMode, approvedSenders, visibleTemplates, selectedTemplate, handleSelectTemplate,
    setProfileId, setNextType, setNextContents, setNextSubject, setNextAll, requiresNextContents, requiresNextSubject, renderPreview,
  };
}

/** ★2026-09-25 카카오 말풍선 미리보기 값 — 템플릿 한 건을 AlimtalkPreview 속성으로. fill 이 있으면 변수를 치환한다 */
export function buildAlimtalkPreviewProps(
  t: AlimtalkTemplate,
  fill?: (text: string | null | undefined) => string,
): React.ComponentProps<typeof AlimtalkPreview> {
  return {
    messageType: (t.message_type || 'BA') as any,
    emphasizeType: (t.emphasize_type || 'NONE') as any,
    templateTitle: t.emphasize_title ? (fill ? fill(t.emphasize_title) : t.emphasize_title) : undefined,
    templateSubtitle: t.emphasize_subtitle || undefined,
    imageUrl: (t as any).image_url || undefined,
    content: fill ? fill(t.content) : t.content,
    extraContent: (t as any).extra_content || undefined,
    adContent: (t as any).ad_content || undefined,
    header: (t as any).template_header || undefined,
    highlight: (t as any).item_highlight || undefined,
    itemList: (t as any).item_list || undefined,
    summary: (t as any).item_summary || undefined,
    buttons: (t.buttons || []) as any,
    profileName: t.profile_name || undefined,
  };
}

/** ★2026-09-25 부달(대체) 발송 편집 — 공용 패널과 알림톡 발송 창 발송 바가 같이 쓴다(원본 마크업 그대로) */
export function AlimtalkFallbackEditor({
  value,
  selectedTemplate,
  setNextType,
  setNextSubject,
  setNextContents,
  requiresNextSubject,
  requiresNextContents,
  renderPreview,
}: {
  value: AlimtalkChannelState;
  selectedTemplate: AlimtalkTemplate | null;
  setNextType: (t: AlimtalkNextType) => void;
  setNextSubject: (v: string) => void;
  setNextContents: (v: string) => void;
  requiresNextSubject: boolean;
  requiresNextContents: boolean;
  renderPreview: (text: string | null | undefined) => string;
}) {
  return (
    <>
            <label className="block text-xs font-medium text-gray-600 mb-1.5">
              부달(대체) 발송
            </label>
            <p className="text-[11px] text-gray-400 mb-2">
              알림톡 전송 실패 시 자동 대체 발송 정책
            </p>
            <div className="grid grid-cols-3 gap-2">
              {NEXT_TYPE_OPTIONS.map((opt) => {
                const active = value.nextType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setNextType(opt.value)}
                    className={`text-left px-3 py-2.5 rounded-xl border transition-all ${
                      active
                        ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-300/50 shadow-sm'
                        : 'bg-white border-gray-200 hover:border-amber-300 hover:bg-amber-50/40'
                    }`}
                  >
                    <div className={`text-xs font-bold ${active ? 'text-amber-900' : 'text-gray-700'}`}>{opt.label}</div>
                    <div className={`text-[10.5px] mt-0.5 leading-tight ${active ? 'text-amber-700' : 'text-gray-400'}`}>{opt.desc}</div>
                  </button>
                );
              })}
            </div>
            {/* ★ D188 (2026-05-21) 영업팀장 신고 #7-(2): L/B 시 LMS 제목 input 신규. */}
            {requiresNextSubject && (
              <div className="mt-2">
                <label className="block text-[11px] text-gray-500 mb-1">
                  대체 LMS 제목 <span className="text-red-500">*</span>
                  <span className="ml-1 text-gray-400">(40자, LMS/MMS는 제목 필수)</span>
                </label>
                <input
                  type="text"
                  value={value.nextSubject || ''}
                  onChange={(e) => setNextSubject(e.target.value)}
                  placeholder="LMS 대체 발송 시 표시될 제목"
                  maxLength={40}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-xs"
                />
                <div className="text-right text-[10px] text-gray-400 mt-0.5">
                  {(value.nextSubject || '').length} / 40자
                </div>
              </div>
            )}
            {/* ★ 2026-07-27: '원문 그대로'는 무엇이 나가는지 화면에서 확정해 보여준다(추측 여지 제거). */}
            {(value.nextType === 'L' || value.nextType === 'S') && (
              <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                <div className="text-[11px] font-medium text-gray-600 mb-1">전환 시 나갈 문구: 위 알림톡 본문 그대로</div>
                <div className="text-[11px] text-gray-500 whitespace-pre-wrap max-h-24 overflow-y-auto leading-relaxed">
                  {renderPreview(selectedTemplate?.content) || '템플릿을 선택하면 표시됩니다.'}
                </div>
              </div>
            )}
            {/* ★ D188 (2026-05-21) 영업팀장 신고 #7-(1): 부달 textarea 영역 확대 rows={3}→{6} + resize-y. */}
            {requiresNextContents && (
              <div className="mt-2">
                <label className="block text-[11px] text-gray-500 mb-1">
                  대체문안 {value.nextType === 'A' ? '(SMS)' : '(LMS)'}{' '}
                  <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={value.nextContents}
                  onChange={(e) => setNextContents(e.target.value)}
                  rows={6}
                  placeholder="알림톡 실패 시 이 문안으로 대체 발송됩니다. (알림톡 본문 변수 #{...}가 자동 적용됩니다)"
                  className={`w-full border rounded px-2 py-1.5 text-xs resize-y ${
                    value.nextContents.trim() ? 'border-gray-300' : 'border-red-300 bg-red-50/40'
                  }`}
                  maxLength={value.nextType === 'A' ? 90 : 2000}
                />
                <div className="flex items-center justify-between mt-0.5">
                  <div className="text-[10px] text-red-500">
                    {value.nextContents.trim()
                      ? ''
                      : '대체문안이 비어 있으면 저장할 수 없습니다. 원문을 쓰려면 "원문 그대로"를 선택하세요.'}
                  </div>
                  <div className="text-[10px] text-gray-400">
                    {value.nextContents.length} /{' '}
                    {value.nextType === 'A' ? '90' : '2000'}자
                  </div>
                </div>
              </div>
            )}
    </>
  );
}

export default function AlimtalkChannelPanel({
  senders,
  templates,
  customerFieldOptions = [],
  value,
  onChange,
  onRequestTemplates,
  sampleRecipient,
}: Props) {
  const {
    previewMode, setPreviewMode, approvedSenders, visibleTemplates, selectedTemplate, handleSelectTemplate,
    setProfileId, setNextType, setNextContents, setNextSubject, requiresNextContents, requiresNextSubject, renderPreview,
  } = useAlimtalkChannel({ senders, templates, customerFieldOptions, value, onChange, sampleRecipient });

  return (
    <div className="border-2 border-blue-200 rounded-2xl overflow-hidden bg-white shadow-sm text-gray-900 [&_input]:text-gray-900 [&_input]:bg-white [&_textarea]:text-gray-900 [&_textarea]:bg-white [&_select]:text-gray-900">
      <div className="p-4 space-y-4">
        {/* 헤더 */}
        <div className="flex items-center gap-2">
          <span className="text-lg">🔔</span>
          <span className="text-sm font-semibold text-blue-800">
            알림톡 (템플릿 기반)
          </span>
        </div>

        {/* 1) 발신프로필 드롭다운 */}
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            발신프로필 <span className="text-red-500">*</span>
          </label>
          {approvedSenders.length === 0 ? (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
              승인된 발신프로필이 없습니다. 슈퍼관리자 승인 후 사용 가능합니다.
            </p>
          ) : approvedSenders.length === 1 ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <strong>{approvedSenders[0].profile_name}</strong>
              {approvedSenders[0].yellow_id && (
                <span className="ml-1 text-emerald-600 font-mono">
                  {approvedSenders[0].yellow_id}
                </span>
              )}
            </div>
          ) : (
            <select
              value={value.profileId}
              onChange={(e) => setProfileId(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm"
            >
              <option value="">선택</option>
              {approvedSenders.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.profile_name}
                  {s.yellow_id ? ` (${s.yellow_id})` : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 2) 템플릿 목록 */}
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            템플릿 <span className="text-red-500">*</span>
          </label>
          {!value.profileId ? (
            <p className="text-xs text-gray-400 py-2">먼저 발신프로필을 선택해주세요.</p>
          ) : visibleTemplates.length === 0 ? (
            <div className="text-center py-6 border border-dashed rounded-lg bg-gray-50">
              <p className="text-sm text-gray-500">승인된 템플릿이 없습니다</p>
              {onRequestTemplates && (
                <button
                  type="button"
                  onClick={onRequestTemplates}
                  className="mt-2 text-xs text-blue-600 hover:underline"
                >
                  템플릿 등록/검수 바로가기
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[240px] overflow-y-auto border border-gray-200 rounded-lg p-1.5 bg-gray-50">
              {visibleTemplates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectTemplate(t)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors text-xs ${
                    selectedTemplate?.id === t.id
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-200 bg-white hover:border-blue-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-800">
                      {t.template_name}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <KakaoStateChip view={t.state_view} />
                      <span className="text-[10px] text-green-700 bg-green-100 px-1.5 py-0.5 rounded">
                        승인
                      </span>
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-2">
                    {t.content}
                  </p>
                  {t.category && (
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      카테고리: {t.category}
                    </p>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ★ D162-4 (2026-05-15) PDF 0515 알림톡 #1 후속: 변수 매핑 영역은 우측 영역(AlimtalkVariableMappingPanel)으로 이동.
            Harold님 명시 "우측에 고객데이터 올렸을때 매칭되는 화면" 의도 + ALIMTALK-DESIGN.md §6-3-D 매뉴얼 정합.
            좌측 패널은 발신프로필+템플릿+미리보기+부달에 집중. setVariable 헬퍼는 외부 상태 sync용으로 유지 (handleSelectTemplate에서 호출). */}

        {/* ★ D162-4 (2026-05-15) PDF 0515 알림톡 #1+#3 후속: 미리보기 영역을 부달 발송 위로 이동 + AlimtalkPreview 컴포넌트 재사용.
            Harold님 명시 "템플릿을 선택하고 나면 그게 카카오알림톡화면으로 전환되고" 의도 + ALIMTALK-DESIGN.md §6-3-D 정합.
            AlimtalkPreview = 16조합(BA/EX/AD/MI × NONE/TEXT/IMAGE/ITEM_LIST) 카카오 말풍선 디자인 + 변수 하이라이트.
            등록 모달(AlimtalkTemplateFormV2)에서 이미 사용 중 — 일관된 디자인 보장.
            previewMode 'template'(원본+변수 하이라이트) vs 'filled'(변수 치환된 결과) 토글 유지. */}
        {/* 4) 카카오 말풍선 미리보기 */}
        {selectedTemplate && (
          <div className="border-t pt-3">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-gray-600">
                미리보기
              </label>
              <div className="flex text-[10px] rounded-md border border-gray-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setPreviewMode('template')}
                  className={`px-2 py-0.5 ${
                    previewMode === 'template'
                      ? 'bg-gray-700 text-white'
                      : 'bg-white text-gray-500'
                  }`}
                >
                  원본
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('filled')}
                  className={`px-2 py-0.5 ${
                    previewMode === 'filled'
                      ? 'bg-gray-700 text-white'
                      : 'bg-white text-gray-500'
                  }`}
                >
                  치환
                </button>
              </div>
            </div>
            <AlimtalkPreview
              {...buildAlimtalkPreviewProps(selectedTemplate, previewMode === 'filled' ? renderPreview : undefined)}
            />
          </div>
        )}

        {/* 5) 부달 발송 */}
        {selectedTemplate && (
          <div className="border-t pt-3">
            <AlimtalkFallbackEditor
              value={value}
              selectedTemplate={selectedTemplate}
              setNextType={setNextType}
              setNextSubject={setNextSubject}
              setNextContents={setNextContents}
              requiresNextSubject={requiresNextSubject}
              requiresNextContents={requiresNextContents}
              renderPreview={renderPreview}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 버튼 리스트(kakao_templates.buttons JSONB)를 QTmsg k_button_json 형식으로 변환
 *
 * 입력: [{ buttonName, buttonType, buttonUrlMobile, buttonUrlPc, ... }, ...]
 * 출력: {"name1":"...","type1":"2","url1_1":"...","url1_2":"...","name2":...}
 */
export function convertButtonsToQTmsg(buttons: any[] | null | undefined): string | null {
  if (!Array.isArray(buttons) || buttons.length === 0) return null;
  const TYPE_MAP: Record<string, string> = {
    DS: '1',       // 배송조회
    WL: '2',       // 웹링크
    AL: '3',       // 앱링크
    BK: '4',       // 봇키워드
    MD: '5',       // 메시지전달
    AC: '6',       // 채널추가
    BC: '4',       // 봇전환(봇키워드로 매핑)
    BF: '4',
    PD: '2',
  };
  const out: Record<string, string> = {};
  buttons.slice(0, 5).forEach((b, i) => {
    const n = i + 1;
    // 필드명: 프론트 폼(buttonName/buttonType/buttonUrlMobile) + IMC 응답(name/linkType/linkMo/linkPc) 양쪽 호환
    out[`name${n}`] =
      b.name || b.buttonName || b.label || `버튼${n}`;
    out[`type${n}`] = TYPE_MAP[b.type || b.buttonType || b.linkType] || '2';
    out[`url${n}_1`] =
      b.url1 || b.urlMobile || b.buttonUrlMobile || b.linkMo || b.url || '';
    out[`url${n}_2`] = b.url2 || b.urlPc || b.buttonUrlPc || b.linkPc || '';
  });
  return JSON.stringify(out);
}
