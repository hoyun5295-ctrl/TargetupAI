/**
 * ★ D96: 직접발송 패널 — Dashboard.tsx에서 분리
 * ★ D137 (2026-04-24): 디자인 전면 리프트 (Claude Design 시안 기반)
 *
 *   - 좌측 520px: 메시지 에디터 (문자/알림톡 채널)
 *   - 우측: 수신자 목록 (직접입력/파일등록/주소록)
 *   - 기능/state/props/유틸 호출은 100% 기존 유지
 *   - 디자인 토큰: packages/frontend/src/styles/direct-send.css (ds-* 클래스)
 *
 * 컨트롤타워:
 *   - formatDate.ts: DIRECT_VAR_MAP, DIRECT_FIELD_LABELS, DIRECT_MAPPING_FIELDS,
 *                    replaceDirectVars, buildAdMessageFront, detectPhoneHeaders,
 *                    normalizePhoneKr, calculateSmsBytes, formatPreviewValue
 *   - textInsert.ts: insertAtCursorPos
 */

import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageSquare, Smartphone, Bell,
  SendHorizontal,
  X, Search, Upload,
  PencilLine, FolderOpen, Contact,
  Asterisk, Archive, Save,
  Eye, ShieldCheck, Lock,
  ChevronDown, Image as ImageIcon,
  Trash2, XCircle, RotateCcw, ChevronRight,
  Plus, Sparkles, Megaphone, Target, MessagesSquare,
} from 'lucide-react';
import { useInboxEntry } from '../utils/inbox-status';   // ★ 2026-11-14 C133 F5 답장 상담
import { PLAN_FEATURE_MIN_PLAN } from '../constants/plan-feature-intros';
import DirectTargetFilterModal, { type FieldMeta } from './DirectTargetFilterModal';
import { fetchTargetExtractionRows, type TargetExtraction } from '../utils/target-extraction';
import { extractionRowsToTable } from '../utils/customerFilterBuild';
import {
  calculateSmsBytes,
  formatPreviewValue,
  DIRECT_VAR_MAP,
  DIRECT_VAR_TO_FIELD,
  DIRECT_FIELD_LABELS,
  DIRECT_MAPPING_FIELDS,
  replaceDirectVars,
  buildAdMessageFront,
  adFooterFront,
  detectPhoneHeaders,
  normalizePhoneKr,
  cellToString,
  resolveRecipientCallback,
} from '../utils/formatDate';
import { insertAtCursorPos } from '../utils/textInsert';
import MmsImagePreview from './shared/MmsImagePreview';
import SmsCharsetNotice from './SmsCharsetNotice';
import { hasUnsupportedSmsChars, SMS_CHARSET_BLOCK_MESSAGE } from '../utils/smsSafeChars';
import { findLinkDefectInText } from '../utils/link-check';
import AlimtalkChannelPanel, {
  validateAlimtalkChannelState,
  type AlimtalkChannelState,
  type AlimtalkSenderProfile,
  type AlimtalkTemplate,
} from './alimtalk/AlimtalkChannelPanel';
import AlimtalkVariableMappingPanel from './alimtalk/AlimtalkVariableMappingPanel';
import '../styles/direct-send.css';
import RecipientDirectInputModal, { type PastePreview, type RowAddResult } from './direct-send/RecipientDirectInputModal';
import { checkDirectSendPaste, planAppend } from '../utils/recipient-paste';
// ★ 2026-09-25 보내기 전 점검(스팸 검사 · 맞춤법 검사) · 발송 바 · 발송 전 경고 · 요금제 안내
//   점검 판정·세 창은 공용 훅(★2026-09-29 R112 · 직접 타겟 발송 창과 같이 쓴다)
import { useSendPrecheck } from './direct-send/useSendPrecheck';
import { useEditorFill } from './direct-send/useEditorFill';
import SendBar from './direct-send/SendBar';

// ============================================================
// Props 인터페이스
// ============================================================

export interface DirectSendPanelProps {
  // 메시지 state
  directSendChannel: 'sms' | 'kakao_alimtalk';
  setDirectSendChannel: (ch: 'sms' | 'kakao_alimtalk') => void;
  directMsgType: 'SMS' | 'LMS' | 'MMS';
  setDirectMsgType: (t: 'SMS' | 'LMS' | 'MMS') => void;
  directSubject: string;
  setDirectSubject: (s: string) => void;
  directMessage: string;
  setDirectMessage: React.Dispatch<React.SetStateAction<string>>;
  directRecipients: any[];
  setDirectRecipients: React.Dispatch<React.SetStateAction<any[]>>;

  // 바이트 계산
  messageBytes: number;
  maxBytes: number;

  // 발신번호
  callbackNumbers: { id: string; phone: string; label: string; is_default: boolean }[];
  selectedCallback: string;
  setSelectedCallback: (s: string) => void;
  useIndividualCallback: boolean;
  setUseIndividualCallback: (b: boolean) => void;
  individualCallbackColumn: string;
  setIndividualCallbackColumn: (col: string) => void;

  // 옵션
  adTextEnabled: boolean;
  handleAdToggle: (enabled: boolean) => void;
  reserveEnabled: boolean;
  setReserveEnabled: (b: boolean) => void;
  reserveDateTime: string;
  setShowReservePicker: (b: boolean) => void;
  splitEnabled: boolean;
  setSplitEnabled: (b: boolean) => void;
  splitCount: number;
  setSplitCount: (n: number) => void;
  /** ★ 0928 분할 간격(분) */
  splitInterval: number;
  setSplitInterval: (n: number) => void;
  optOutNumber: string;

  // MMS
  mmsUploadedImages: { url: string; serverPath?: string; file?: File }[];
  setMmsUploadedImages: React.Dispatch<React.SetStateAction<any[]>>;
  setShowMmsUploadModal: (b: boolean) => void;

  // 스팸필터
  isSpamFilterLocked: boolean;
  setSpamFilterData: (d: any) => void;
  setShowSpamFilter: (b: boolean) => void;
  /** ★ 2026-09-25 스팸 검사 창이 열려 있는가 — 닫히면 점검 칸이 검사 원장을 다시 본다 */
  spamModalOpen?: boolean;

  // ★ D152+ AI 다듬기 요금제 잠금 (BASIC 이상 + TRIAL만 활성, FREE/STARTER 잠금)
  isAiMessagingLocked?: boolean;
  /**
   * ★ 2026-11-17 C140 — 대시보드 한 줄 배너에서 넘어온 한 줄(값이 있을 때만 AI 다듬기가 그 한 줄로 열린다 · 없으면 평소의 직접발송 창 그대로).
   *   받은 쪽(점검 훅)이 onRefineHandoffTaken 을 불러 대시보드의 넘김 값을 비운다.
   */
  refineHandoff?: string | null;
  onRefineHandoffTaken?: () => void;

  // ★ 2026-07-04 미가입 보조기능 잠금 통일 — 스팸필터/AI 다듬기 클릭 시 요금제 업그레이드 모달(PlanUpgradeModal)
  /** 요금제가 필요한 기능을 눌렀을 때 — 공통 안내 창(PlanFeatureModal)의 기능 id(constants/plan-feature-intros.ts) */
  onLockedFeature: (featureId: string) => void;

  // 카카오 (알림톡 전용 — 문자는 건드리지 않음)
  kakaoTemplates: any[];
  kakaoSelectedTemplate: any;
  setKakaoSelectedTemplate: (t: any) => void;
  kakaoTemplateVars: Record<string, string>;
  setKakaoTemplateVars: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  alimtalkFallback: 'N' | 'S' | 'L' | 'A' | 'B';
  setAlimtalkFallback: (f: 'N' | 'S' | 'L' | 'A' | 'B') => void;
  kakaoMessage: string;
  setKakaoMessage: (m: string) => void;
  alimtalkSenders?: AlimtalkSenderProfile[];
  alimtalkProfileId?: string;
  setAlimtalkProfileId?: (id: string) => void;
  alimtalkNextContents?: string;
  setAlimtalkNextContents?: (v: string) => void;
  // ★ D188 (2026-05-21) 영업팀장 신고 #7-(2): LMS 대체 제목 (L/B 시 필수).
  alimtalkNextSubject?: string;
  setAlimtalkNextSubject?: (v: string) => void;
  customerFieldOptions?: { key: string; label: string }[];

  // 미리보기/특수문자/보관함
  setShowDirectPreview: (b: boolean) => void;
  setShowSpecialChars: (s: 'direct' | 'target' | null) => void;
  setShowTemplateBox: (s: 'direct' | 'target' | null) => void;
  setShowTemplateSave: (s: 'direct' | 'target' | null) => void;
  setTemplateSaveName: (s: string) => void;
  loadTemplates: () => void;

  // 주소록
  setShowAddressBook: (b: boolean) => void;
  setAddressGroups: (g: any[]) => void;

  // 전송 확인
  onSendConfirm: (data: any) => void;
  setToast: (t: { show: boolean; type: 'success' | 'error' | 'warning'; message: string }) => void;

  // LMS/SMS 전환 모달
  lmsKeepAccepted: boolean;
  smsOverrideAccepted: boolean;
  setPendingBytes: (n: number) => void;
  setShowLmsConfirm: (b: boolean) => void;
  setShowSmsConvert: (d: any) => void;

  // 유틸 함수
  getFullMessage: (msg: string) => string;
  getMaxByteMessage: (msg: string, recipients: any[], varMap: Record<string, string>) => string;
  formatPhoneNumber: (phone: string) => string;
  formatRejectNumber: (num: string) => string;

  // 닫기
  onClose: () => void;

  // ★ D162-4 (2026-05-15) 2차: 직접발송 모달 헤더에서 알림톡 발송 풀 화면 모달 진입 callback.
  //   Harold님 명시 정합 — DashboardHeader 메뉴 대신 모달 내부에서 진입해 사용자 혼란 차단.
  onAlimtalkOpen?: () => void;
  /** ★ 2026-07-29 브랜드메시지 발송 풀 화면 진입. 알림톡과 같은 패턴이되 성격이 다르다 —
   *  알림톡은 검수된 템플릿을 고르러 가는 진입이고, 브랜드는 발신프로필만 있으면
   *  이 수신자에게 바로 쓰는 진입이다(자유형은 템플릿 코드를 요구하지 않는다). */
  onBrandOpen?: () => void;
  /** ★ 2026-10-20 「타겟추출」 칸 잠김(고객 DB 잠금과 같은 축 · 판정 = 대시보드 isCustomerDbLocked) */
  targetExtractLocked: boolean;
  /** 잠긴 「타겟추출」 칸을 눌렀다 — 구독 잠금 창 또는 기능 안내(대시보드가 고른다) */
  onTargetExtractLocked: () => void;
  /** AI 숨김 사용자 — 추출 창의 말로 고르기(AI) 줄을 숨긴다 */
  hideAi?: boolean;
}

// ============================================================
// 컴포넌트
// ============================================================

export default function DirectSendPanel(props: DirectSendPanelProps) {
  const {
    directSendChannel, setDirectSendChannel,
    directMsgType, setDirectMsgType,
    directSubject, setDirectSubject,
    directMessage, setDirectMessage,
    directRecipients, setDirectRecipients,
    messageBytes, maxBytes,
    callbackNumbers, selectedCallback, setSelectedCallback,
    useIndividualCallback, setUseIndividualCallback,
    individualCallbackColumn, setIndividualCallbackColumn,
    adTextEnabled, handleAdToggle,
    reserveEnabled, setReserveEnabled, reserveDateTime, setShowReservePicker,
    splitEnabled, setSplitEnabled, splitCount, setSplitCount, splitInterval, setSplitInterval,
    optOutNumber,
    mmsUploadedImages, setMmsUploadedImages, setShowMmsUploadModal,
    isSpamFilterLocked, setSpamFilterData, setShowSpamFilter, spamModalOpen = false,
    isAiMessagingLocked, onLockedFeature,
    refineHandoff = null, onRefineHandoffTaken,
    kakaoTemplates, kakaoSelectedTemplate, setKakaoSelectedTemplate,
    kakaoTemplateVars, setKakaoTemplateVars,
    alimtalkFallback, setAlimtalkFallback,
    setKakaoMessage,
    alimtalkSenders = [],
    alimtalkProfileId = '',
    setAlimtalkProfileId,
    alimtalkNextContents = '',
    setAlimtalkNextContents,
    alimtalkNextSubject = '',
    setAlimtalkNextSubject,
    customerFieldOptions = [],
    setShowDirectPreview, setShowSpecialChars, setShowTemplateBox,
    setShowTemplateSave, setTemplateSaveName, loadTemplates,
    setShowAddressBook, setAddressGroups,
    onSendConfirm, setToast,
    lmsKeepAccepted, smsOverrideAccepted,
    setPendingBytes, setShowLmsConfirm, setShowSmsConvert,
    getFullMessage, getMaxByteMessage, formatPhoneNumber, formatRejectNumber,
    onClose,
    onAlimtalkOpen,
    onBrandOpen,
    targetExtractLocked, onTargetExtractLocked, hideAi = false,
  } = props;

  // ★ D120: 커서 위치 기반 변수 삽입용 ref
  const directTextareaRef = useRef<HTMLTextAreaElement>(null);
  const directCursorPosRef = useRef<number>(0);
  // ★ 2026-11-14 C133 F5 답장 상담 — 상담을 켠 회사에만 「상담 번호 넣기」(그 회사에 묶인 번호 글자를 본문에 넣는다 · 새 변수 없음)
  const inbox = useInboxEntry();

  // ★ D152+ AI 인라인 다듬기 모달(맞춤법 결과 창에서 연다) = 공용 훅(useSendPrecheck)이 소유(★2026-09-29 R112).

  // ★ 2026-08-16 옛 진입 안내 팝업의 glow 리스너 쌍 제거(설계서 §5-1 B) — dispatch 측(Dashboard)과 함께 폐기.

  // ★ D224+ (2026-05-27) 영업팀장 박성용 신고 #2 fix: DirectSendPanel unmount 시 body.style.overflow='' reset 영구 안전망.
  //   옛 D218+ = AlimtalkSendModal:427~438 useEffect 안전망만 추가됨 + DirectSendPanel 대칭 안전망 누락 사고.
  //   외부 다른 모달이 body.overflow='hidden' 적용 후 cleanup 누락 시 DirectSendPanel 안 스크롤 영구 차단 사고 영구 차단.
  //   (AlimtalkSendModal:427~438 패턴 정확 미러)
  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined' && document.body) {
        document.body.style.overflow = '';
      }
    };
  }, []);

  // ★ D137 UI: 변수 삽입 드롭다운 (발신번호 옆 병치)
  const [varMenuOpen, setVarMenuOpen] = useState(false);
  const varMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!varMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (varMenuRef.current && !varMenuRef.current.contains(e.target as Node)) {
        setVarMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [varMenuOpen]);

  // ★ D137 UI: 회신번호 커스텀 드롭다운(native select 대체 — 5개 이상 스크롤 + 검색) = 발송 바 부품(SendBar)이 소유(★2026-09-29 R112)

  // ============================================================
  // 내부 state
  // ============================================================
  // ★ D137 UI: 초기엔 아무것도 선택되지 않은 상태 (파일등록이 디폴트처럼 보이는 현상 제거)
  const [directInputMode, setDirectInputMode] = useState<'file' | 'direct' | 'address' | 'target' | null>(null);
  const [directDragActive, setDirectDragActive] = useState(false);
  // ★ 2026-10-20 「타겟추출」 — 담은 고객을 이 창의 명단으로 들인다(옛 직접 타겟 발송 창으로 넘기지 않는다).
  //   직접발송 치환값은 이름 · 회신번호 · 기타1~3 뿐이다(Harold 1020) → 보관본 전체 행을 받아 파일등록과 같은 칸 맞추기 창에서 고른다.
  //   세대 = 아래 mappingSeqRef 하나(beginRecipientSource) — 마지막에 누른 불러오기 방식만 칸 맞추기 표 · 명단에 쓴다.
  const [showTargetExtract, setShowTargetExtract] = useState(false);
  const [targetLoading, setTargetLoading] = useState(false);
  // ★ 2026-10-20 빈 목록 칸을 누르면 파일등록 칸의 파일 고르기를 연다(옛: 문서 전체에서 클래스로 찾음 → 알림톡 창의 같은 클래스를 잡을 수 있었다)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [directFileHeaders, setDirectFileHeaders] = useState<string[]>([]);
  const [directFilePreview, setDirectFilePreview] = useState<any[]>([]);
  const [directFileData, setDirectFileData] = useState<any[]>([]);
  const [directColumnMapping, setDirectColumnMapping] = useState<{ [key: string]: string }>({});
  const [directFileLoading, setDirectFileLoading] = useState(false);
  const [directMappingLoading, setDirectMappingLoading] = useState(false);
  // ★ 2026-09-25 파일 매핑 세대 — 처리 중 매핑 창을 닫거나(= 취소) 패널이 사라지면(창 닫힘) 늦게 끝난 결과를 발송 명단에 쓰지 않는다
  //   (주소록 불러오기와 같은 규칙). ⛔ 닫기를 잠그지 않는다 — 처리가 예외로 멈추면 영구히 갇힌다(Codex 12R). 닫기 = 취소다.
  const mappingSeqRef = useRef(0);
  useEffect(() => () => { mappingSeqRef.current++; }, []);
  const closeMapping = () => {
    mappingSeqRef.current++;
    setDirectMappingLoading(false);
    setDirectShowMapping(false);
  };
  // ★ 2026-10-20 받는 사람 불러오기를 새로 시작(직접입력 · 파일등록 · 주소록 · 타겟추출) = 이 세대를 올린다.
  //   칸 맞추기 표 · 창 · 등록이 한 세대만 보므로, 불러오던 파일 분석 · 타겟추출 명단 · 열린 칸 맞추기 · 진행 중 등록이 모두 늦은 결과가 된다
  //   (Codex 2R 같은 부류 두 번 — 표를 채우는 세대와 등록 세대가 따로라 서로를 못 막았다 → 하나로).
  const beginRecipientSource = () => {
    closeMapping();
    setDirectFileLoading(false);
    setTargetLoading(false);
    return mappingSeqRef.current;
  };
  const [directLoadingProgress, setDirectLoadingProgress] = useState(0);
  const [directShowMapping, setDirectShowMapping] = useState(false);
  const [showDirectInput, setShowDirectInput] = useState(false);
  const [dedupEnabled, setDedupEnabled] = useState(true);
  const [unsubFilterEnabled, setUnsubFilterEnabled] = useState(true);
  const [directSearchQuery, setDirectSearchQuery] = useState('');
  const [selectedRecipients, setSelectedRecipients] = useState<Set<number>>(new Set());
  // ★ 2026-09-25 명단이 바뀌면(파일·주소록·직접입력·발송 뒤 비움) 선택을 비운다 — 선택은 순번이라 새 명단에서는 다른 번호를 가리킨다.
  //   알림톡·브랜드 창과 같은 규칙(Codex 3R 같은 뿌리 · Harold "같은 문제면 같이").
  useEffect(() => { setSelectedRecipients(new Set()); }, [directRecipients]);
  // ★ D137 (0423 D3): 페이지네이션
  const [directPage, setDirectPage] = useState(0);

  // ============================================================
  // ★ 2026-09-25 보내기 전 점검 (설계 docs/2026-09-25-direct-send-precheck-design.md)
  //   스팸 검사 = 검사 원장(최근 24시간 · 같은 발신번호 · 같은 문안)으로 판정한다(화면 기억이 아니다).
  //   맞춤법 = 미가입 월 5회 · 요금제 무제한(서버가 센다). 글이 바뀌는 것은 [고치기]를 누를 때뿐이다.
  // ============================================================

  /** 스팸 검사에 싣는 글 — 검사 창과 최근 검사 조회가 같은 계산을 쓴다(두 벌이면 "검사했는데 안 했다"가 된다) */
  const buildSpamTestContent = () => {
    const msg = directMessage || '';
    const firstR = directRecipients[0];
    const replaceVars = (text: string) => {
      if (!text || !firstR) return text;
      return replaceDirectVars(text, firstR, selectedCallback);
    };
    const smsRaw = buildAdMessageFront(msg, 'SMS', adTextEnabled, optOutNumber);
    const lmsRaw = buildAdMessageFront(msg, 'LMS', adTextEnabled, optOutNumber);
    const smsMsg = replaceVars(smsRaw);
    const lmsMsg = replaceVars(lmsRaw);
    return { smsMsg, lmsMsg, firstR, vars: DIRECT_VAR_MAP.map((v) => v.variable), fill: replaceVars };
  };

  const precheck = useSendPrecheck({
    message: directMessage, setMessage: setDirectMessage, subject: directSubject, setSubject: setDirectSubject, msgType: directMsgType,
    callback: selectedCallback, useIndividualCallback, adTextEnabled, optOutNumber,
    recipientsKey: directRecipients, hasRecipients: directRecipients.length > 0,
    buildSpamTestContent,
    measureSmsBytes: (t: string) => calculateSmsBytes(getFullMessage(getMaxByteMessage(t, directRecipients, DIRECT_VAR_TO_FIELD))),
    spamModalOpen, isSpamFilterLocked, isAiMessagingLocked, onLockedFeature,
    setSpamFilterData, setShowSpamFilter, setToast,
    onSendAnyway: () => { void stageAndConfirm(); },
    refineHandoff, onRefineHandoffTaken,
  });

  // ── 본문 칸: 창(전체 화면) 높이를 채우고 넘치면 칸 안 스크롤 = 공용 훅(★2026-09-29 R112 · 직접 타겟 발송 창과 같이 쓴다) ──
  const { editorScrollRef, focusEditorFromBlank } = useEditorFill(
    directTextareaRef, directCursorPosRef,
    [directMessage, directMsgType, adTextEnabled, mmsUploadedImages.length, directSendChannel],
  );
  const openDirectPreview = () => {
    if (!directMessage.trim()) { setToast({ show: true, type: 'error', message: '메시지를 입력해주세요' }); return; }
    setShowDirectPreview(true);
  };

  // ── 분할 풍선 · 발송 전 경고 ──
  const [sendBusy, setSendBusy] = useState(false);

  // ============================================================
  // 헬퍼
  // ============================================================
  const calculateBytes = calculateSmsBytes;
  // ★ 2026-11-27 C167-A(R111 S5) — 꼬리 = 공용 함수(번호 = 저장값 그대로 = 폰 미리보기 · 실제 발송과 같은 글 · 옛: 하이픈을 넣어 그림)
  const getAdSuffix = () => adFooterFront(directMsgType, optOutNumber);

  // 바이트 진행도 — 0~1
  const byteRatio = Math.min(messageBytes / Math.max(1, maxBytes), 1);
  const byteState: 'ok' | 'warn' | 'danger' =
    byteRatio >= 1 ? 'danger' : byteRatio >= 0.8 ? 'warn' : byteRatio >= 0.5 ? 'warn' : 'ok';

  // ============================================================
  // 전송 유효성 검사 + 확인 모달
  // ============================================================
  const handleSendClick = async () => {
    if (directRecipients.length === 0) {
      setToast({ show: true, type: 'error', message: '수신자를 추가해주세요' });
      return;
    }
    if (!directMessage.trim()) {
      setToast({ show: true, type: 'error', message: '메시지를 입력해주세요' });
      return;
    }
    if (!selectedCallback && !useIndividualCallback) {
      setToast({ show: true, type: 'error', message: '회신번호를 선택해주세요' });
      return;
    }
    if (useIndividualCallback && directRecipients.some((r: any) => !r.callback)) {
      setToast({ show: true, type: 'error', message: '개별회신번호가 없는 수신자가 있습니다. 일반 회신번호를 선택해주세요.' });
      return;
    }
    if ((directMsgType === 'LMS' || directMsgType === 'MMS') && !directSubject.trim()) {
      setToast({ show: true, type: 'error', message: '제목을 입력해주세요' });
      return;
    }
    // ★ 2026-09-10 문자로 보낼 수 없는 글자가 남아 있으면 발송하지 않는다(설계 D2 · 본문 아래 안내에서 바꾼다)
    if (hasUnsupportedSmsChars(directMessage, directMsgType === 'SMS' ? '' : directSubject)) {
      setToast({ show: true, type: 'error', message: SMS_CHARSET_BLOCK_MESSAGE });
      return;
    }
    // ★2026-09-22 본문에 실존하지 않는 도메인이 있으면 보내지 않는다 — 받는 사람이 눌러도 안 열린다.
    //   서버도 같은 판정으로 막지만(차감 앞) 여기서 먼저 알려 주면 왕복이 없다. 판정은 공용 CT가 소유한다.
    //   단문은 제목을 싣지 않으므로(위 글자 검사와 같은 축) 숨은 제목의 링크로 막지 않는다.
    const linkDefect = findLinkDefectInText(directMessage) || findLinkDefectInText(directMsgType === 'SMS' ? '' : directSubject, '제목의 링크는');
    if (linkDefect) {
      setToast({ show: true, type: 'error', message: linkDefect });
      return;
    }

    if (directMsgType === 'SMS' && messageBytes > 90 && !smsOverrideAccepted) {
      setPendingBytes(messageBytes);
      setShowLmsConfirm(true);
      return;
    }

    if (directMsgType !== 'SMS' && !lmsKeepAccepted && mmsUploadedImages.length === 0) {
      const smsMaxMsg = getMaxByteMessage(directMessage, directRecipients, DIRECT_VAR_TO_FIELD);
      const smsFullMsg = buildAdMessageFront(smsMaxMsg, 'SMS', adTextEnabled, optOutNumber);
      const smsBytes = calculateBytes(smsFullMsg);
      if (smsBytes <= 90) {
        setShowSmsConvert({ show: true, from: 'direct', currentBytes: messageBytes, smsBytes, count: directRecipients.length });
        return;
      }
    }

    // ★ 2026-09-25 보내기 전 경고 — 스팸 검사 안 함·막힘·미완료 · 맞춤법 고칠 곳 남음이면 먼저 묻는다(막지는 않는다)
    setSendBusy(true);
    try {
      const warn = await precheck.decideSendWarn();
      if (warn) { precheck.showSendWarn(warn); return; }
    } finally {
      setSendBusy(false);
    }
    await stageAndConfirm();
  };

  /** 수신자 적재 → 서버 집계 → 전송 확인 창(★ 2026-09-25 경고 창의 [그냥 보내기]도 여기로 온다) */
  const stageAndConfirm = async () => {
    const token = localStorage.getItem('token') || '';
    // ★ 2026-06-04 재배치: 모달 전에 staging 적재 → 서버 count(중복/수신거부)로 모달 카운트.
    //   옛 phones 통째 POST(/unsubscribes/check) + 프론트 중복 계산 폐기 — 대량(50만+)에서도 안 죽고
    //   commit/worker와 숫자가 정확히 일치. 청크(5만) 적재라 body 한도·timeout 무관.
    const CHUNK = 50000;
    let stagingId: string | undefined;
    let invalidCount = 0;   // ★ 2026-11-25 C163(R108) — 번호 · 회신번호가 번호 칸(20자)을 넘어 서버가 넣지 않은 수
    for (let i = 0; i < directRecipients.length; i += CHUNK) {
      const slice = directRecipients.slice(i, i + CHUNK).map((r: any) => ({
        phone: r.phone,
        name: cellToString(r.name),
        extra1: cellToString(r.extra1),
        extra2: cellToString(r.extra2),
        extra3: cellToString(r.extra3),
        callback: resolveRecipientCallback(r, useIndividualCallback, individualCallbackColumn) || r.callback || null,
      }));
      const stageRes = await fetch('/api/campaigns/direct-send/stage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ stagingId, recipients: slice }),
      });
      const stageData = await stageRes.json();
      if (!stageData.success) {
        setToast({ show: true, type: 'error', message: `수신자 업로드 실패: ${stageData.error || ''}` });
        return;
      }
      stagingId = stageData.stagingId;
      invalidCount += Number(stageData.skipped || 0);
    }
    const countRes = await fetch('/api/campaigns/direct-send/count', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      // ★ 2026-09-27 한줄로 V2 S5-05 — 광고면 수신거부를 항상 뺀다(서버와 같은 판정 · 확인 창 숫자 = 실제 발송 수)
      body: JSON.stringify({ stagingId, dedupEnabled, unsubFilterEnabled: unsubFilterEnabled || adTextEnabled, adEnabled: adTextEnabled }),
    });
    const countData = await countRes.json();
    if (!countData.success) {
      setToast({ show: true, type: 'error', message: countData.error || '발송 대상 집계에 실패했습니다.' });
      return;
    }

    onSendConfirm({
      show: true,
      type: reserveEnabled ? 'scheduled' : 'immediate',
      count: countData.sendCount,
      unsubscribeCount: countData.unsubscribeCount,
      duplicateCount: countData.duplicateCount,
      invalidCount,
      dateTime: reserveEnabled && reserveDateTime ? reserveDateTime : undefined,
      from: 'direct',
      msgType: directMsgType,
      dedupEnabled,
      unsubFilterEnabled: unsubFilterEnabled || adTextEnabled,
      stagingId,
    });
  };


  // 알림톡 전송
  const handleAlimtalkSend = async () => {
    if (directRecipients.length === 0) { setToast({ show: true, type: 'error', message: '수신자를 추가해주세요' }); return; }
    if (!kakaoSelectedTemplate) { setToast({ show: true, type: 'error', message: '템플릿을 선택해주세요' }); return; }
    if (!['approved', 'APPROVED', 'APR', 'A'].includes(kakaoSelectedTemplate.status)) { setToast({ show: true, type: 'error', message: '승인된 템플릿만 발송 가능합니다' }); return; }
    // ★ D224+ (2026-05-27) 영업팀장 박성용 신고 fix: frontend self-fail-safe 검증 분기 추가 (AlimtalkSendModal:371~384 패턴 미러).
    //   옛 사고 = 본 함수 검증 누락 → backend 진입 후 catch → toast 발생 + 사용자 혼란.
    // ★ 2026-07-27: 전환재발송 검증을 공용 CT(validateAlimtalkChannelState)로 통일 — 백엔드 규칙과 동일.
    const fallbackViolation = validateAlimtalkChannelState({
      profileId: '', templateCode: '', templateId: '', variableMap: {},
      nextType: alimtalkFallback as any,
      nextContents: alimtalkNextContents,
      nextSubject: alimtalkNextSubject,
    });
    if (fallbackViolation) {
      setToast({ show: true, type: 'error', message: fallbackViolation });
      return;
    }
    let finalContent = kakaoSelectedTemplate.content;
    Object.entries(kakaoTemplateVars).forEach(([k, v]) => { finalContent = finalContent.replace(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), v); });
    setKakaoMessage(finalContent);
    const token = localStorage.getItem('token');
    const phones = directRecipients.map((r: any) => r.phone);
    const checkRes = await fetch('/api/unsubscribes/check', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ phones }) });
    const checkData = await checkRes.json();
    const unsubCount = checkData.unsubscribeCount || 0;
    const dupCount = checkData.duplicateCount || 0;
    onSendConfirm({ show: true, type: 'immediate', count: directRecipients.length - unsubCount - dupCount, unsubscribeCount: unsubCount, duplicateCount: dupCount, from: 'direct', msgType: '알림톡' });
  };


  // 파일 업로드
  const handleFileUpload = async (file: File) => {
    const seq = beginRecipientSource();   // ★ 2026-10-20 불러오던 타겟추출 명단 · 열린 칸 맞추기는 버린다(마지막에 누른 것만)
    setDirectFileLoading(true);
    const formData = new FormData();
    formData.append('file', file);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/upload/parse?includeData=true', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (seq !== mappingSeqRef.current) return;
      if (data.success) {
        setDirectFileHeaders(data.headers);
        setDirectFilePreview(data.preview);
        setDirectFileData(data.allData || data.preview);
        setDirectInputMode('file');
        setDirectShowMapping(true);
        setDirectColumnMapping({});
      } else {
        setToast({ show: true, type: 'error', message: data.error || '파일 파싱 실패' });
      }
    } catch {
      if (seq === mappingSeqRef.current) setToast({ show: true, type: 'error', message: '파일 업로드 중 오류가 발생했습니다.' });
    } finally {
      if (seq === mappingSeqRef.current) setDirectFileLoading(false);
    }
  };

  // 파일 매핑 적용
  const handleMappingApply = async () => {
    if (!directColumnMapping.phone) {
      setToast({ show: true, type: 'error', message: '수신번호는 필수입니다.' });
      return;
    }
    const seq = ++mappingSeqRef.current;
    setDirectMappingLoading(true);
    setDirectLoadingProgress(0);
    await new Promise(resolve => setTimeout(resolve, 10));

    const total = directFileData.length;
    const chunkSize = 5000;
    const mapped: any[] = [];

    for (let i = 0; i < total; i += chunkSize) {
      const chunk = directFileData.slice(i, i + chunkSize);
      const processed = chunk.map(row => {
        const phone = normalizePhoneKr(row[directColumnMapping.phone]);
        const entry: any = {
          // ★ D137 (0424): 원본 파일 헤더 키 보존 — 개별회신번호 매핑 (r[individualCallbackColumn])이
          // 미리보기/CT-08 resolveRecipientCallback에서 원본 헤더로 값 접근하기 때문.
          // D99 원칙: "축소된 객체에서 resolveRecipientCallback 호출 금지" 준수.
          ...row,
          phone,
          // ★ D150-3 (2026-05-09) PDF #5: 0/'0' 값 보존 (cellToString — null/undefined만 빈문자열)
          name: directColumnMapping.name ? cellToString(row[directColumnMapping.name]) : '',
          extra1: directColumnMapping.extra1 ? cellToString(row[directColumnMapping.extra1]) : '',
          extra2: directColumnMapping.extra2 ? cellToString(row[directColumnMapping.extra2]) : '',
          extra3: directColumnMapping.extra3 ? cellToString(row[directColumnMapping.extra3]) : '',
          callback: directColumnMapping.callback ? normalizePhoneKr(row[directColumnMapping.callback]) : '',
        };
        if (directSendChannel === 'kakao_alimtalk' && kakaoSelectedTemplate) {
          const vars = kakaoSelectedTemplate.content?.match(/#{[^}]+}/g) || [];
          const varValues: Record<string, string> = {};
          vars.forEach((varName: string, vi: number) => {
            const mappedCol = (directColumnMapping as any)[`tplvar_${vi}`];
            if (mappedCol) varValues[varName] = cellToString(row[mappedCol]);
          });
          entry._templateVars = varValues;
        }
        return entry;
      }).filter(r => r.phone && r.phone.length >= 10);

      mapped.push(...processed);
      setDirectLoadingProgress(Math.min(100, Math.round((i + chunkSize) / total * 100)));
      await new Promise(resolve => setTimeout(resolve, 10));
    }

    if (seq !== mappingSeqRef.current) return;   // 처리 중 매핑 창을 닫았거나(취소) 패널이 사라졌다 — 명단에 쓰지 않는다
    setDirectRecipients(mapped);
    setDirectMappingLoading(false);
    setDirectShowMapping(false);
  };

  // ★ 2026-10-20 「타겟추출」 담기 → 보관본 전체 행 → 칸 맞추기 창(번호 · 이름은 미리 맞춤 · 적용은 파일과 같은 handleMappingApply)
  const handleTargetExtracted = async (extraction: TargetExtraction, meta: FieldMeta[]) => {
    const seq = beginRecipientSource();   // 불러오던 파일 분석 결과 · 열린 칸 맞추기는 버린다(마지막에 누른 것만)
    setShowTargetExtract(false);
    setTargetLoading(true);
    try {
      const r = await fetchTargetExtractionRows(extraction);
      if (seq !== mappingSeqRef.current) return;
      if (!r.ok) {
        setToast({ show: true, type: 'error', message: r.expired ? '담은 명단의 보관 시간이 지났습니다. 다시 추출해 주세요.' : (r.error || '명단을 불러오지 못했습니다.') });
        return;
      }
      const t = extractionRowsToTable(r.data.recipients, meta);
      setDirectFileHeaders(t.headers);
      setDirectFilePreview(t.data.slice(0, 5));
      setDirectFileData(t.data);
      setDirectColumnMapping(t.mapping);
      setDirectInputMode('target');
      setDirectShowMapping(true);
      if (extraction.skippedNoPhone > 0) {
        setToast({ show: true, type: 'warning', message: `휴대폰 번호가 없는 ${extraction.skippedNoPhone.toLocaleString()}명은 뺐습니다` });
      }
    } finally {
      if (seq === mappingSeqRef.current) setTargetLoading(false);
    }
  };

  // ============================================================
  // 파생값
  // ============================================================
  const selectedCallbackValue = useIndividualCallback
    ? `__col__${individualCallbackColumn}`
    : selectedCallback;

  // ============================================================
  // JSX
  // ============================================================

  return (
    <div
      className="ds-scope ds-backdrop"
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <div className="ds-modal">

        {/* ============ 모달 헤더 ============ */}
        <header className="ds-modal__header">
          <div className="flex items-center gap-3">
            <div className="ds-head-icon">
              <SendHorizontal size={18} strokeWidth={1.75} />
            </div>
            <div>
              <div className="ds-head-title">직접발송</div>
              <div className="ds-head-sub">메시지를 작성하고 수신자에게 바로 전송합니다</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* ★ 2026-07-31 채널 전환 버튼 재작성 — 옅은 outline 칩이라 창닫기와 구분이 안 됐다.
                발송 채널을 바꾸는 동작이라 화면에서 가장 무거운 축이어야 한다.
                아이콘을 그라데이션 타일로 세우고 라벨 아래 한 줄 설명을 붙여 눌러야 할 것으로 읽히게 한다.
                (0515에 카카오 노란색이 튄다고 톤다운한 이력이 있어, 색은 면이 아니라 아이콘에만 쓴다) */}
            {onAlimtalkOpen && (
              <button
                type="button"
                onClick={onAlimtalkOpen}
                className="group inline-flex items-center gap-2.5 pl-2 pr-3.5 py-1.5 rounded-xl bg-white ring-1 ring-slate-200 shadow-sm hover:ring-amber-300 hover:shadow-md transition text-left"
                title="알림톡 발송 화면으로 전환"
              >
                <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow-sm shadow-amber-500/30 shrink-0">
                  <Bell size={14} strokeWidth={2} className="text-white" />
                </span>
                <span className="leading-tight">
                  <span className="block text-[13px] font-semibold text-slate-800">알림톡 발송</span>
                  <span className="hidden lg:block text-[10px] text-slate-400">검수 템플릿으로 보내기</span>
                </span>
              </button>
            )}
            {/* ★ 2026-07-29 브랜드메시지 — 요금제 제한 없이 전체 개방. 채널 연동(발신프로필)만 전제다. */}
            {onBrandOpen && (
              <button
                type="button"
                onClick={onBrandOpen}
                className="group inline-flex items-center gap-2.5 pl-2 pr-3.5 py-1.5 rounded-xl bg-white ring-1 ring-slate-200 shadow-sm hover:ring-violet-300 hover:shadow-md transition text-left"
                title="브랜드메시지 발송 화면으로 전환"
              >
                <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-500 flex items-center justify-center shadow-sm shadow-violet-500/30 shrink-0">
                  <Megaphone size={14} strokeWidth={2} className="text-white" />
                </span>
                <span className="leading-tight">
                  <span className="block text-[13px] font-semibold text-slate-800">브랜드메시지</span>
                  <span className="hidden lg:block text-[10px] text-slate-400">검수 없이 바로 보내기</span>
                </span>
              </button>
            )}
            <button className="ds-close-btn ds-t" onClick={onClose}>
              <X size={14} strokeWidth={1.75} />
              <span>창닫기</span>
            </button>
          </div>
        </header>

        {/* ============ 2컬럼 body ============ */}
        <div className="ds-modal__body">

          {/* ====== 좌측: 메시지 에디터 ====== */}
          <section className="ds-section">

            {/* ★ D162-4 (2026-05-15) 2차: Harold님 명시 — 채널 탭 자체 제거.
                직접발송 = 문자(SMS/LMS/MMS) 단일 모드.
                알림톡은 헤더의 카카오 노란색 '알림톡 발송' 버튼으로 진입 → AlimtalkSendModal 풀 화면.
                directSendChannel state는 'sms' 고정 (mount 시 Dashboard.onDirectSend가 강제 reset).
                ★ 2026-08-17 죽어 있던 RCS 분기 제거 — 남겨 두면 그 state를 재사용하는 순간
                  차감만 되고 적재는 0건인 경로가 살아난다(백엔드 화이트리스트로도 함께 막았다). */}

            {/* === SMS 채널 === */}
            {directSendChannel === 'sms' && (
              <>
                {/* SMS/LMS/MMS 세그먼트 */}
                <div className="ds-seg">
                  {(['SMS', 'LMS', 'MMS'] as const).map(t => (
                    <button
                      key={t}
                      type="button"
                      className={directMsgType === t ? 'ds-seg--on' : ''}
                      onClick={() => {
                        setDirectMsgType(t);
                        if (t !== 'MMS') setMmsUploadedImages([]);
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                {/* 제목 (LMS/MMS 전용) */}
                {(directMsgType === 'LMS' || directMsgType === 'MMS') && (
                  <div className="relative flex-shrink-0">
                    {adTextEnabled && (
                      <span className="ds-ad-prefix ds-ad-prefix--subject absolute left-[12px] top-1/2 -translate-y-1/2">(광고)</span>
                    )}
                    <input
                      type="text"
                      value={directSubject}
                      onChange={(e) => setDirectSubject(e.target.value)}
                      placeholder="제목을 입력해주세요 (필수)"
                      className="ds-subject-in"
                      style={adTextEnabled ? { paddingLeft: 54 } : undefined}
                    />
                  </div>
                )}

                {/* 본문 에디터 — ★ 2026-09-25 (광고) · 본문 · 수신거부 줄이 한 흐름(Harold "자동부착은 메세지창 안에 고정").
                    본문 칸은 창(전체 화면) 높이를 채우고, 넘치면 칸 안에서 스크롤 + 미리보기 안내. */}
                <div className="ds-editor-wrap ds-t">
                  <div
                    ref={editorScrollRef}
                    className="ds-editor-body ds-editor-flow"
                    onMouseDown={focusEditorFromBlank}
                  >
                    {adTextEnabled && (
                      <span className="ds-ad-prefix absolute left-0 top-0 z-10">(광고)</span>
                    )}
                    <textarea
                      ref={directTextareaRef}
                      rows={1}
                      data-char-target="direct"
                      value={directMessage}
                      onChange={(e) => { setDirectMessage(e.target.value); directCursorPosRef.current = e.target.selectionStart; }}
                      onSelect={(e) => { directCursorPosRef.current = (e.target as HTMLTextAreaElement).selectionStart; }}
                      placeholder="전송하실 내용을 입력하세요."
                      spellCheck={false}
                      style={adTextEnabled ? { textIndent: 52 } : undefined}
                    />
                    {adTextEnabled && (
                      <div className="ds-optout-line" title="광고 문자에 자동으로 붙는 문구라 고칠 수 없어요">
                        <Lock size={12} strokeWidth={2} />
                        <span className="ds-num">{getAdSuffix()}</span>
                        <small>자동으로 붙어요</small>
                      </div>
                    )}
                  </div>

                  {/* MMS 이미지 박스 */}
                  {directMsgType === 'MMS' && (
                    <div className="ds-mms-box ds-t" onClick={() => setShowMmsUploadModal(true)}>
                      <span className="ds-mms-box__title">
                        <ImageIcon size={13} strokeWidth={1.75} />
                        MMS 이미지
                      </span>
                      {mmsUploadedImages.length > 0 ? (
                        <div className="flex items-center gap-2">
                          <MmsImagePreview images={mmsUploadedImages} size="xs" compact />
                          <span className="text-[11.5px] text-amber-700 font-medium">수정</span>
                        </div>
                      ) : (
                        <span className="ds-mms-box__hint">클릭하여 이미지 첨부 →</span>
                      )}
                    </div>
                  )}

                  {/* 편집 칸 안 도구 줄 — 줄바꿈 금지(버튼은 줄지 않는다) */}
                  <div className="ds-editor-tools">
                    <div className="ds-editor-tools__l">
                    <button type="button" className="ds-util ds-t" onClick={() => setShowSpecialChars('direct')}>
                      <Asterisk size={13} strokeWidth={1.75} />
                      <span>특수문자</span>
                    </button>
                    {inbox.enabled && inbox.numbers.length > 0 && (
                      <button type="button" className="ds-util ds-t" title="이 번호로 문자하면 상담해 드린다고 안내할 때 넣어요" onClick={() => insertAtCursorPos(directCursorPosRef.current, formatPhoneNumber(inbox.numbers[0]) || inbox.numbers[0], setDirectMessage, directTextareaRef.current, directCursorPosRef)}>
                        <MessagesSquare size={13} strokeWidth={1.75} />
                        <span>상담 번호 넣기</span>
                      </button>
                    )}
                    <button type="button" className="ds-util ds-t" onClick={() => { loadTemplates(); setShowTemplateBox('direct'); }}>
                      <Archive size={13} strokeWidth={1.75} />
                      <span>보관함</span>
                    </button>
                    <button type="button" className="ds-util ds-t" onClick={() => {
                      if (!directMessage.trim()) { setToast({ show: true, type: 'error', message: '저장할 메시지를 먼저 입력해주세요.' }); return; }
                      setTemplateSaveName(''); setShowTemplateSave('direct');
                    }}>
                      <Save size={13} strokeWidth={1.75} />
                      <span>문자저장</span>
                    </button>
                        <div className="ds-var-wrap" ref={varMenuRef}>
                          <button
                            type="button"
                            className={`ds-util ds-util--line ds-t ${varMenuOpen ? 'ds-var-trigger--on' : ''}`}
                            onClick={() => setVarMenuOpen(o => !o)}
                          >
                            <Plus size={13} strokeWidth={2} />
                            <span>변수</span>
                            <ChevronDown size={12} strokeWidth={2} className={`ds-var-chev ${varMenuOpen ? 'ds-var-chev--open' : ''}`} />
                          </button>
                          {varMenuOpen && (
                            <div className="ds-var-menu" role="menu">
                              <div className="ds-var-menu__head">본문에 변수를 삽입합니다</div>
                              {DIRECT_VAR_MAP.map(v => (
                                <button
                                  key={v.fieldKey}
                                  type="button"
                                  role="menuitem"
                                  className={`ds-var-item ds-t ${v.fieldKey === 'callback' ? 'ds-var-item--callback' : ''}`}
                                  onClick={() => {
                                    insertAtCursorPos(
                                      directCursorPosRef.current,
                                      v.variable,
                                      setDirectMessage,
                                      directTextareaRef.current,
                                      directCursorPosRef,
                                    );
                                    setVarMenuOpen(false);
                                  }}
                                >
                                  <span className="ds-var-item__label">{v.label}</span>
                                  <span className="ds-var-item__code">{v.variable}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                    </div>
                    <div className="ds-editor-tools__r">
                      <span className={`ds-bytes ${messageBytes > maxBytes ? 'ds-bytes--over' : messageBytes >= maxBytes * 0.8 ? 'ds-bytes--warn' : ''}`}>
                        <b>{messageBytes.toLocaleString()}</b> / {maxBytes.toLocaleString()} <small>byte</small>
                      </span>
                      <button type="button" className="ds-util ds-util--preview ds-t" onClick={openDirectPreview}>
                        <Eye size={13} strokeWidth={1.9} />
                        <span>미리보기</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* ★ 2026-09-10 문자로 보낼 수 없는 글자 — 누르면 본문·제목을 대체표로 바꾼다 */}
                <SmsCharsetNotice
                  texts={[directMessage, directMsgType === 'SMS' ? '' : directSubject]}
                  onApply={(fix) => {
                    setDirectMessage((prev) => fix(prev));
                    if (directMsgType !== 'SMS' && fix(directSubject) !== directSubject) setDirectSubject(fix(directSubject));
                  }}
                />

                {/* ★ 2026-09-25 보내기 전 점검 — 스팸 검사 · 맞춤법 검사(설계 docs/2026-09-25-direct-send-precheck-design.md §2) */}
                {precheck.tiles}
              </>
            )}

            {/* ★ 2026-08-17 RCS 채널 블록 제거 — 진입 동선이 없는 죽은 분기였고, 그 안의
                "미지원 단말은 SMS/LMS로 자동 폴백" 안내는 실제로 그렇게 동작한 적이 없다(중계 규격에
                대체문자 필드 자체가 없다). 채널·개통·대체발송을 함께 여는 설계 =
                docs/2026-08-17-rcs-integration-design.md */}

            {/* === 알림톡 채널 === */}
            {directSendChannel === 'kakao_alimtalk' && (
              <>
                <AlimtalkChannelPanel
                  senders={alimtalkSenders}
                  templates={kakaoTemplates as AlimtalkTemplate[]}
                  customerFieldOptions={customerFieldOptions}
                  value={{
                    profileId: alimtalkProfileId,
                    templateCode: kakaoSelectedTemplate?.template_code || '',
                    templateId: kakaoSelectedTemplate?.id || '',
                    variableMap: kakaoTemplateVars,
                    nextType: alimtalkFallback,
                    nextContents: alimtalkNextContents,
                    // ★ D224+ (2026-05-27) 영업팀장 박성용 신고 fix: LMS 대체 제목 매핑 누락 정정.
                    //   옛 사고 = AlimtalkChannelPanel 안 사용자 입력 nextSubject 값이 DirectSendPanel state에 반영 X → backend payload alimtalkNextSubject = '' 영구 사고.
                    nextSubject: alimtalkNextSubject,
                  }}
                  onChange={(v: AlimtalkChannelState) => {
                    if (setAlimtalkProfileId) setAlimtalkProfileId(v.profileId);
                    const nextTpl = kakaoTemplates.find((t: any) => t.id === v.templateId) || null;
                    setKakaoSelectedTemplate(nextTpl);
                    setKakaoTemplateVars(v.variableMap);
                    setAlimtalkFallback(v.nextType);
                    if (setAlimtalkNextContents) setAlimtalkNextContents(v.nextContents);
                    // ★ D224+ (2026-05-27) 영업팀장 박성용 신고 fix: nextSubject 변경 시 state 반영 (옛 D188 setter 호출 누락 정정).
                    if (setAlimtalkNextSubject) setAlimtalkNextSubject(v.nextSubject || '');
                  }}
                />
                <button
                  type="button"
                  className="ds-btn-primary ds-btn-primary--blue ds-t"
                  onClick={handleAlimtalkSend}
                  disabled={!kakaoSelectedTemplate || !['approved', 'APPROVED', 'APR', 'A'].includes(kakaoSelectedTemplate?.status)}
                >
                  <Bell size={17} strokeWidth={2} />
                  <span>{!kakaoSelectedTemplate ? '템플릿을 선택해주세요' : (directRecipients.length > 0 ? `${directRecipients.length.toLocaleString()}명에게 알림톡 발송` : '알림톡 발송하기')}</span>
                </button>
              </>
            )}
          </section>

          {/* 구분선 */}
          <div className="ds-modal__vdiv" />

          {/* ====== 우측: 수신자 관리 ====== */}
          <section className="ds-recipients flex flex-col gap-4 min-w-0">

            {/* ★ D162-4 (2026-05-15) PDF 0515 알림톡 #1: 알림톡 채널일 때만 변수 매칭 박스 노출.
                Harold님 명시 "우측에 고객데이터 올렸을때 매칭되는 화면" + ALIMTALK-DESIGN.md §6-3-D 정합.
                문자는 영향 0 — 분기 조건으로 알림톡만 표시. */}
            {directSendChannel === 'kakao_alimtalk' && (
              <AlimtalkVariableMappingPanel
                selectedTemplate={kakaoSelectedTemplate}
                variableMap={kakaoTemplateVars}
                onVariableMapChange={(next) => setKakaoTemplateVars(next)}
                customerFieldOptions={customerFieldOptions}
                sampleRecipient={directRecipients[0] || null}
                recipientCount={directRecipients.length}
              />
            )}

            {/* ★ 2026-10-20 받는 사람 불러오기 4칸(Harold 목업 승인) — 직접입력 · 파일등록 · 주소록 · 타겟추출.
                옛 3칸 탭(ds-rtab)은 알림톡 · 브랜드메시지 창이 그대로 쓴다(이 칸 CSS = ds-src 따로). */}
            <div className="ds-src-wrap">
            <div className="ds-src-head">받는 사람 불러오기</div>
            <div className="ds-src-grid">
              <button
                type="button"
                className={`ds-src ${directInputMode === 'direct' ? 'ds-src--on' : ''}`}
                onClick={() => { beginRecipientSource(); setDirectInputMode('direct'); setShowDirectInput(true); }}
              >
                <span className="ds-src-ic"><PencilLine size={18} strokeWidth={1.75} /></span>
                <span className="ds-src-tx"><b>직접입력</b><small>번호 붙여넣기</small></span>
              </button>

              <label className={`ds-src ${directInputMode === 'file' ? 'ds-src--on' : ''} ${directFileLoading ? 'ds-src--loading' : ''}`}>
                <span className="ds-src-ic"><FolderOpen size={18} strokeWidth={1.75} /></span>
                <span className="ds-src-tx"><b>{directFileLoading ? '파일 분석중...' : '파일등록'}</b><small>엑셀 · CSV</small></span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileUpload(file);
                    e.target.value = '';
                  }}
                />
              </label>

              <button
                type="button"
                className={`ds-src ${directInputMode === 'address' ? 'ds-src--on' : ''}`}
                onClick={async () => {
                  const seq = beginRecipientSource();   // 불러오던 파일 · 타겟추출 결과는 버린다
                  setDirectInputMode('address');
                  const token = localStorage.getItem('token');
                  const res = await fetch('/api/address-books/groups', { headers: { Authorization: `Bearer ${token}` } });
                  const data = await res.json();
                  if (seq !== mappingSeqRef.current) return;   // 그사이 다른 방식을 눌렀거나 창이 닫혔다 — 주소록 창을 열지 않는다(Codex 3R)
                  if (data.success) setAddressGroups(data.groups || []);
                  setShowAddressBook(true);
                }}
              >
                <span className="ds-src-ic"><Contact size={18} strokeWidth={1.75} /></span>
                <span className="ds-src-tx"><b>주소록</b><small>저장한 그룹</small></span>
              </button>

              {/* 잠겨도 숨기지 않는다 — 누르면 요금제 안내(기능 설명)가 열린다(잠김 판정 = 대시보드) */}
              <button
                type="button"
                className={`ds-src ds-src--target ${targetExtractLocked ? 'ds-src--lock' : ''} ${directInputMode === 'target' ? 'ds-src--on' : ''} ${targetLoading ? 'ds-src--loading' : ''}`}
                disabled={targetLoading}
                onClick={() => { if (targetExtractLocked) { onTargetExtractLocked(); return; } beginRecipientSource(); setShowTargetExtract(true); }}
              >
                <span className="ds-src-ic"><Target size={18} strokeWidth={1.75} /></span>
                <span className="ds-src-tx"><b>{targetLoading ? '불러오는 중...' : '타겟추출'}</b><small>{targetExtractLocked ? `${PLAN_FEATURE_MIN_PLAN}부터` : '고객 DB 조건'}</small></span>
                {targetExtractLocked && <span className="ds-src-lockmark" aria-hidden="true"><Lock size={11} strokeWidth={2.2} /></span>}
              </button>
            </div>

            {/* 카운트 · 중복제거 · 수신거부제거 · 검색 — 4칸이 한 줄을 다 쓰도록 두 선택을 건수 줄로 옮겼다 */}
            <div className="ds-count-row">
              <div className="ds-count-wrap">
                <span className="ds-count-label">총</span>
                <span className="ds-count-num">{directRecipients.length.toLocaleString()}</span>
                <span className="ds-count-label">건</span>
              </div>
              <label className="ds-opt-chip">
                <input
                  type="checkbox"
                  className="ds-chk"
                  checked={dedupEnabled}
                  onChange={e => setDedupEnabled(e.target.checked)}
                />
                <span>중복제거</span>
              </label>
              {/* ★ 2026-09-27 한줄로 V2 S5-05 — 광고는 수신거부 번호를 항상 뺀다(법) · 켠 채로 잠근다 */}
              <label className="ds-opt-chip" title={adTextEnabled ? '광고 문자는 수신거부 번호를 항상 뺍니다' : undefined}>
                <input
                  type="checkbox"
                  className="ds-chk"
                  checked={unsubFilterEnabled || adTextEnabled}
                  disabled={adTextEnabled}
                  onChange={e => setUnsubFilterEnabled(e.target.checked)}
                />
                <span>수신거부제거{adTextEnabled ? ' · 광고는 항상' : ''}</span>
              </label>
              <div className="ds-search-wrap ds-count-search">
                <Search size={15} strokeWidth={1.75} />
                <input
                  type="text"
                  className="ds-search-in"
                  placeholder="수신번호 검색"
                  value={directSearchQuery}
                  onChange={(e) => { setDirectSearchQuery(e.target.value); setDirectPage(0); setSelectedRecipients(new Set()); }}
                />
              </div>
            </div>
            </div>

            {/* 리스트 프레임 */}
            <div className="ds-list-frame">
              {(() => {
                const activeFields = directRecipients.length > 0
                  // ★ D150-3 (2026-05-09) PDF #5: 0/'0' 값 컬럼도 헤더 표시되도록 falsy → null/undefined 체크
                  ? (['name', 'callback', 'extra1', 'extra2', 'extra3'] as const).filter(f => directRecipients.some(r => r[f] != null && String(r[f]).trim() !== ''))
                  : (directSendChannel === 'sms'
                    ? (['name', 'callback', 'extra1', 'extra2', 'extra3'] as const).filter(f => directColumnMapping[f])
                    : []);

                const DIRECT_PAGE_SIZE = 10;
                const filtered = directRecipients
                  .map((r, idx) => ({ ...r, originalIdx: idx }))
                  .filter(r => !directSearchQuery || String(r.phone || '').includes(directSearchQuery));
                const totalPages = Math.max(1, Math.ceil(filtered.length / DIRECT_PAGE_SIZE));
                const currentPage = Math.min(directPage, Math.max(0, totalPages - 1));
                const pageItems = filtered.slice(currentPage * DIRECT_PAGE_SIZE, (currentPage + 1) * DIRECT_PAGE_SIZE);

                return (
                  <>
                    {/* 헤더 */}
                    <div className="ds-list-head">
                      <label className="flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          className="ds-chk ds-chk--lg"
                          // ★ 2026-09-25 선택 범위 = 지금 보이는 목록(검색 결과) — 알림톡·브랜드 창과 같은 규칙(Codex 3R · Harold "같은 문제면 같이").
                          //   예전에는 검색 중에 누르면 숨은 번호까지 골라 선택삭제가 안 보이는 수신자를 지웠다.
                          checked={filtered.length > 0 && filtered.every((r) => selectedRecipients.has(r.originalIdx))}
                          disabled={filtered.length === 0}
                          onChange={(e) => {
                            const visible = filtered.map((r) => r.originalIdx);
                            if (e.target.checked) setSelectedRecipients(new Set([...selectedRecipients, ...visible]));
                            else setSelectedRecipients(new Set([...selectedRecipients].filter((i) => !visible.includes(i))));
                          }}
                        />
                      </label>
                      <span>수신번호</span>
                      {activeFields.length > 0 ? (
                        <div className="ds-head-extra">
                          {activeFields.map(f => (
                            <span key={f} className="flex-1 min-w-0">{DIRECT_FIELD_LABELS[f] || f}</span>
                          ))}
                        </div>
                      ) : <span />}
                    </div>

                    {/* 바디 */}
                    {directRecipients.length === 0 ? (
                      <div className="ds-list-empty">
                        <div
                          className={`ds-dropzone ds-t w-full ${directDragActive ? 'ds-dropzone--active' : ''}`}
                          onClick={() => {
                            fileInputRef.current?.click();
                          }}
                          onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setDirectDragActive(true); }}
                          onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDirectDragActive(true); }}
                          onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDirectDragActive(false); }}
                          onDrop={(e) => {
                            e.preventDefault(); e.stopPropagation();
                            setDirectDragActive(false);
                            const file = e.dataTransfer?.files?.[0];
                            if (file) handleFileUpload(file);
                          }}
                        >
                          <svg width="76" height="76" viewBox="0 0 76 76" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                            <rect x="20" y="14" width="40" height="50" rx="6" fill="#FFFFFF" stroke="#D6D3D1" strokeWidth="1.5" />
                            <rect x="30" y="8" width="20" height="10" rx="3" fill="#ECFDF5" stroke="#10B981" strokeWidth="1.5" />
                            <rect x="28" y="28" width="24" height="2.5" rx="1.25" fill="#E7E5E4" />
                            <rect x="28" y="36" width="18" height="2.5" rx="1.25" fill="#E7E5E4" />
                            <rect x="28" y="44" width="22" height="2.5" rx="1.25" fill="#E7E5E4" />
                            <circle cx="52" cy="54" r="8" fill="#10B981" />
                            <path d="M48.5 54 L51 56.5 L55.5 51.5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                          </svg>
                          <div>
                            <div className="text-[14px] font-semibold text-stone-800">파일을 업로드하거나 직접 입력해주세요</div>
                            <div className="text-[12.5px] text-stone-500 mt-1">CSV · XLSX · XLS 형식을 지원합니다</div>
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="ds-btn-sec px-4 pointer-events-none border border-emerald-200 bg-emerald-50 text-emerald-700">
                              <Upload size={14} strokeWidth={1.75} />
                              <span>파일 선택</span>
                            </span>
                            <span className="text-[12px] text-stone-400">또는 여기로 드래그</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="ds-list-body">
                          {pageItems.length === 0 ? (
                            <div className="py-12 text-center text-stone-400 text-[13px]">
                              {directSearchQuery ? `"${directSearchQuery}" 검색 결과가 없습니다` : '데이터가 없습니다'}
                            </div>
                          ) : (
                            pageItems.map((r) => (
                              <div key={r.originalIdx} className="ds-list-row">
                                <label className="flex items-center cursor-pointer">
                                  <input
                                    type="checkbox"
                                    className="ds-chk"
                                    checked={selectedRecipients.has(r.originalIdx)}
                                    onChange={(e) => {
                                      const s = new Set(selectedRecipients);
                                      if (e.target.checked) s.add(r.originalIdx);
                                      else s.delete(r.originalIdx);
                                      setSelectedRecipients(s);
                                    }}
                                  />
                                </label>
                                <span className="ds-num text-stone-800 font-medium">{formatPhoneNumber(r.phone)}</span>
                                <span className="ds-cell-extra">
                                  {activeFields.map(f => {
                                    const raw = r[f];
                                    const v = raw ? (f === 'callback' ? formatPhoneNumber(raw) : String(raw)) : '-';
                                    return (
                                      <span key={f} className={f === 'callback' ? 'ds-cell-callback' : ''}>
                                        <span className="val" title={v}>{v}</span>
                                      </span>
                                    );
                                  })}
                                </span>
                              </div>
                            ))
                          )}
                        </div>

                        {/* 페이지네이션 */}
                        {totalPages > 1 && (
                          <div className="ds-page">
                            <button
                              onClick={() => setDirectPage((p) => Math.max(0, p - 1))}
                              disabled={currentPage === 0}
                            >
                              이전
                            </button>
                            <span className="ds-page-num">{currentPage + 1} / {totalPages}</span>
                            <button
                              onClick={() => setDirectPage((p) => Math.min(totalPages - 1, p + 1))}
                              disabled={currentPage >= totalPages - 1}
                            >
                              다음
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </>
                );
              })()}
            </div>

            {/* 하단 액션 — 우측 섹션 하단 (원래 자리) */}
            <div className="ds-bottom-actions">
              <div className="flex items-center gap-1">
                <button type="button" className="ds-ter ds-ter--danger ds-t" onClick={() => {
                  if (selectedRecipients.size === 0) { setToast({ show: true, type: 'error', message: '선택된 항목이 없습니다' }); return; }
                  setDirectRecipients(prev => prev.filter((_, idx) => !selectedRecipients.has(idx)));
                  setSelectedRecipients(new Set());
                }}>
                  <Trash2 size={13} strokeWidth={1.75} />
                  <span>선택삭제</span>
                </button>
                <button type="button" className="ds-ter ds-ter--danger ds-t" onClick={() => {
                  if (directRecipients.length === 0) return;
                  setDirectRecipients([]);
                  setSelectedRecipients(new Set());
                }}>
                  <XCircle size={13} strokeWidth={1.75} />
                  <span>전체삭제</span>
                </button>
              </div>
              <button type="button" className="ds-ter ds-t" onClick={() => {
                setDirectRecipients([]);
                setDirectMessage('');
                setDirectSubject('');
                setMmsUploadedImages([]);
                setSelectedRecipients(new Set());
                setSelectedCallback('');
              }}>
                <RotateCcw size={13} strokeWidth={1.75} />
                <span>초기화</span>
              </button>
            </div>
          </section>
        </div>

        {/* ============ ★ 2026-09-25 발송 바 — 왼쪽 열에 맞춘 옵션 3칸(예약·분할·광고) + 발신번호 · 전송 ============
            발신번호 고르기는 옛 본문 아래 줄에서 옮겨 왔다(원본 그대로 · 위로 열린다). 두 곳에 두지 않는다. */}
        {directSendChannel === 'sms' && (
          <SendBar
            reserveEnabled={reserveEnabled} setReserveEnabled={setReserveEnabled}
            reserveDateTime={reserveDateTime} setShowReservePicker={setShowReservePicker}
            splitEnabled={splitEnabled} setSplitEnabled={setSplitEnabled}
            splitCount={splitCount} setSplitCount={setSplitCount}
            splitInterval={splitInterval} setSplitInterval={setSplitInterval}
            recipientCount={directRecipients.length}
            adTextEnabled={adTextEnabled} handleAdToggle={handleAdToggle}
            callbackNumbers={callbackNumbers} selectedCallback={selectedCallback} setSelectedCallback={setSelectedCallback}
            useIndividualCallback={useIndividualCallback} setUseIndividualCallback={setUseIndividualCallback}
            individualCallbackColumn={individualCallbackColumn} setIndividualCallbackColumn={setIndividualCallbackColumn}
            individualColumns={(directFileHeaders.length > 0
              ? detectPhoneHeaders(directFileHeaders, directFileData).filter(h => h !== directColumnMapping.phone)
              : []
            ).map(h => ({ key: h, label: h, sample: cellToString(directFileData[0]?.[h]) }))}
            formatPhoneNumber={formatPhoneNumber}
            sendLabel={directRecipients.length > 0 ? `${directRecipients.length.toLocaleString()}명에게 전송하기` : '전송하기'}
            onSend={handleSendClick}
            sendDisabled={sendBusy}
          />
        )}

        {/* ★ 2026-10-20 직접 타겟 추출 창 — 문서 맨 위로 띄운다(직접발송 창 z 50 위 · 창 안 transform 영향 없음) */}
        {showTargetExtract && createPortal(
          <DirectTargetFilterModal
            show
            onClose={() => setShowTargetExtract(false)}
            onExtracted={(ext, meta) => { void handleTargetExtracted(ext, meta); }}
            hideAi={hideAi}
          />,
          document.body,
        )}

        {/* ============ 파일 매핑 모달 ============ */}
        {directShowMapping && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[650px] max-h-[90vh] overflow-y-auto">
              <div className="px-5 py-3 border-b bg-emerald-50 flex justify-between items-center">
                <div>
                  <h3 className="font-semibold text-[14px] text-emerald-900 flex items-center gap-2">
                    {directInputMode === 'target' ? <Target size={14} strokeWidth={1.75} /> : <FolderOpen size={14} strokeWidth={1.75} />}
                    {directInputMode === 'target' ? '고객 항목 맞추기' : '컬럼 매핑'}
                  </h3>
                  <p className="text-[11.5px] text-emerald-700/80 mt-0.5">
                    {directInputMode === 'target'
                      ? '직접발송은 이름 · 회신번호 · 기타1~3으로 바꿔 넣습니다. 넣을 고객 항목만 고르세요'
                      : '수신번호 필수, 나머지는 사용할 항목만 선택'}
                  </p>
                </div>
                {/* ★ 2026-09-25 닫기 = 취소 — 처리 중에 닫으면 늦게 끝난 결과가 사람이 고친 명단을 덮지 않는다 */}
                <button onClick={closeMapping} className="text-stone-500 hover:text-stone-700">
                  <X size={16} strokeWidth={1.75} />
                </button>
              </div>
              <div className="px-5 py-4">
                {/* 수신번호 필수 */}
                <div className="flex items-center gap-3 p-3 bg-red-50 rounded-lg border border-red-200 mb-3">
                  <span className="text-xs font-bold text-red-700 w-20 shrink-0">수신번호 *</span>
                  <ChevronRight size={14} strokeWidth={1.75} className="text-stone-400" />
                  <select className="flex-1 border border-red-300 rounded px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-red-400 min-w-0"
                    value={directColumnMapping.phone || ''} onChange={(e) => setDirectColumnMapping({ ...directColumnMapping, phone: e.target.value })}>
                    <option value="">-- 선택 --</option>
                    {directFileHeaders.map((h, i) => {
                      // ★ D150-3 (2026-05-09) PDF #5: 0/'0' 보존
                      const sample = cellToString(directFileData[0]?.[h]);
                      return <option key={i} value={h}>{h}{sample !== '' ? ` (예: ${sample.slice(0, 15)})` : ''}</option>;
                    })}
                  </select>
                </div>
                {directSendChannel === 'sms' && (
                  <div className="grid grid-cols-2 gap-2">
                    {DIRECT_MAPPING_FIELDS.map(field => (
                      <div key={field.key} className="flex items-center gap-2 p-2 bg-stone-50 rounded-lg min-w-0">
                        <span className="text-xs font-medium text-stone-600 w-14 shrink-0">{field.label}</span>
                        <select className="flex-1 border rounded px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-emerald-400 min-w-0"
                          value={(directColumnMapping as any)[field.key] || ''} onChange={(e) => setDirectColumnMapping({ ...directColumnMapping, [field.key]: e.target.value })}>
                          <option value="">-- 선택 --</option>
                          {directFileHeaders.map((h, i) => {
                            // ★ D150-3 (2026-05-09) PDF #5: 0/'0' 보존
                            const sample = cellToString(directFileData[0]?.[h]);
                            return <option key={i} value={h}>{h}{sample !== '' ? ` (예: ${sample.slice(0, 15)})` : ''}</option>;
                          })}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
                {directSendChannel === 'kakao_alimtalk' && kakaoSelectedTemplate && (
                  <div>
                    <p className="text-xs font-medium text-blue-700 mb-2">템플릿 변수 매핑</p>
                    <div className="grid grid-cols-2 gap-2">
                      {(kakaoSelectedTemplate.content?.match(/#{[^}]+}/g) || []).map((varName: string, i: number) => {
                        const varKey = `tplvar_${i}`;
                        return (
                          <div key={varKey} className="flex items-center gap-2 p-2 bg-blue-50 rounded-lg min-w-0">
                            <span className="text-xs font-medium text-blue-700 w-20 shrink-0 truncate">{varName}</span>
                            <select className="flex-1 border border-blue-200 rounded px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-400 min-w-0"
                              value={(directColumnMapping as any)[varKey] || ''} onChange={(e) => setDirectColumnMapping({ ...directColumnMapping, [varKey]: e.target.value })}>
                              <option value="">-- 선택 --</option>
                              {directFileHeaders.map((h, hi) => {
                                // ★ D150-3 (2026-05-09) PDF #5: 0/'0' 보존
                                const sample = cellToString(directFileData[0]?.[h]);
                                return <option key={hi} value={h}>{h}{sample !== '' ? ` (예: ${sample.slice(0, 15)})` : ''}</option>;
                              })}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                    {!kakaoSelectedTemplate.content?.match(/#{[^}]+}/g) && (
                      <p className="text-xs text-stone-400 py-2">템플릿에 변수가 없습니다 (수신번호만 매핑)</p>
                    )}
                  </div>
                )}
                {directSendChannel === 'kakao_alimtalk' && !kakaoSelectedTemplate && (
                  <div className="p-3 bg-amber-50 rounded-lg border border-amber-200">
                    <p className="text-xs text-amber-700">먼저 알림톡 템플릿을 선택해주세요.</p>
                  </div>
                )}
                {Object.values(directColumnMapping).some(v => v) && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {Object.entries(directColumnMapping).filter(([, v]) => v).map(([k, v]) => {
                      const labels: Record<string, string> = { phone: '수신번호', ...DIRECT_FIELD_LABELS };
                      let label = labels[k] || k;
                      if (k.startsWith('tplvar_') && kakaoSelectedTemplate) {
                        const vars = kakaoSelectedTemplate.content?.match(/#{[^}]+}/g) || [];
                        const idx = parseInt(k.replace('tplvar_', ''));
                        label = vars[idx] || k;
                      }
                      return (
                        <span key={k} className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">{label} → {v}</span>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="px-5 py-3 border-t bg-stone-50 flex justify-between items-center">
                <span className="text-xs text-stone-600">총 <strong>{directFileData.length.toLocaleString()}</strong>건</span>
                <div className="flex gap-2">
                  <button onClick={closeMapping} className="px-4 py-2 border rounded-lg text-xs font-medium hover:bg-stone-100">취소</button>
                  <button onClick={handleMappingApply} disabled={!directColumnMapping.phone || directMappingLoading}
                    className="px-6 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold disabled:opacity-50"
                  >{directMappingLoading ? `처리중... ${directLoadingProgress}%` : '등록하기'}</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ============ 직접입력 모달 ============ */}
        {/* ★ 2026-09-25 직접입력 창 = 알림톡·브랜드와 같은 공용 창(Harold 목업 v2). 두 방식 토글 · 입력하는 동안 검수.
            더하기 규칙은 원래 그대로다: 여러 줄 = 유효한 번호를 전부 더함(중복은 보낼 때 [중복제거]가 뺀다) · 한 건씩 = 한 줄씩 더함.
            처음 열리는 방식도 원래대로 — 문구에 변수가 있으면 한 건씩, 없으면 붙여넣기(언제든 바꿀 수 있다). */}
        {(() => {
          const usedVars = directSendChannel === 'sms'
            ? DIRECT_VAR_MAP.filter(v => directMessage.includes(v.variable)).map(v => v.fieldKey)
            : [];
          const rowFieldKeys = usedVars.length > 0 ? usedVars : ['name'];
          const varOf = (f: string) => DIRECT_VAR_MAP.find(v => v.fieldKey === f)?.variable;
          const previewPaste = (text: string): PastePreview => {
            const check = checkDirectSendPaste(text);
            const plan = planAppend(check.phones, directRecipients.map((r: any) => r?.phone), false);
            return {
              add: plan.add.length,
              notes: plan.dup > 0
                ? [dedupEnabled
                  ? { text: `중복 ${plan.dup.toLocaleString()} · 보낼 때 빠져요`, tone: 'neutral' as const }
                  : { text: `같은 번호 ${plan.dup.toLocaleString()} · 중복제거가 꺼져 있어 여러 번 나가요`, tone: 'warn' as const }]
                : [],
              invalid: check.invalid,
            };
          };
          const onSubmitPaste = (text: string) => {
            const newRecipients = checkDirectSendPaste(text).phones
              .map(phone => ({ phone, name: '', extra1: '', extra2: '', extra3: '', callback: '' }));
            setDirectRecipients(prev => [...prev, ...newRecipients]);
            setDirectInputMode('direct');
          };
          const onAddRow = (values: Record<string, string>): RowAddResult => {
            const phone = normalizePhoneKr(values.phone);
            if (!phone || phone.length < 10) return { ok: false, error: '수신번호를 확인해 주세요(10자리 이상 숫자)' };
            const entry: any = { phone, name: '', extra1: '', extra2: '', extra3: '', callback: '' };
            rowFieldKeys.forEach(f => {
              const val = values[f] || '';
              entry[f] = f === 'callback' ? normalizePhoneKr(val) : val;
            });
            setDirectRecipients(prev => [...prev, entry]);
            setDirectInputMode('direct');
            return { ok: true, phone };
          };
          return (
            <RecipientDirectInputModal
              open={showDirectInput}
              onClose={() => setShowDirectInput(false)}
              tone="emerald"
              unit="건"
              currentCount={directRecipients.length}
              pasteHint="메모장·엑셀에서 복사해 붙여넣기 · 한 줄에 하나씩"
              pastePlaceholder={'01012345678\n01087654321\n01011112222'}
              previewPaste={previewPaste}
              onSubmitPaste={onSubmitPaste}
              pasteWarning={usedVars.length > 0
                ? `문구에 ${usedVars.map(f => varOf(f) || f).join(' ')} 가 있어요. 번호만 넣은 줄은 그 값이 비어요 · 값까지 넣으려면 [변수와 함께 한 건씩]`
                : null}
              rows={directSendChannel === 'sms' ? {
                fields: rowFieldKeys.map(f => ({ key: f, label: DIRECT_FIELD_LABELS[f] || f, tag: varOf(f) })),
                initial: usedVars.length > 0,
                onAdd: onAddRow,
              } : undefined}
            />
          );
        })()}

        {/* ★ 2026-09-25 맞춤법 결과 · 발송 전 경고 · 요금제 안내 · AI 다듬기 = 공용 훅(useSendPrecheck) */}
        {precheck.modals}

      </div>
    </div>
  );
}
