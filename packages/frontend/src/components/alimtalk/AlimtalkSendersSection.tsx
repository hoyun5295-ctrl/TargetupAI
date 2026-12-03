/**
 * 알림톡/브랜드메시지 발신프로필 관리 섹션 (슈퍼관리자 전용)
 *
 * AdminDashboard "발송 관리 > 알림톡 관리" 탭 내부에 임베드되는 공용 섹션.
 * AlimtalkSendersPage.tsx도 이 컴포넌트를 감싸서 사용.
 *
 * 기능:
 * - 전 회사 발신프로필 목록 (IMC 연동 상태 + 승인 워크플로우)
 * - 승인/반려 액션 (PENDING_APPROVAL만)
 * - 승인 상태 필터 탭 (전체 / 승인대기 / 승인완료 / 반려)
 * - 발신프로필 등록 Wizard (3-Step)
 * - 080 무료수신거부 설정
 * - 카테고리 수동 동기화 버튼
 */

import { useEffect, useMemo, useState } from 'react';
import SenderRegistrationWizard from './SenderRegistrationWizard';
// ★ 2026-08-04 IMC 계정 → 회사 이관 모달 (딜러 이관 후 발신프로필 연결 + 템플릿 가져오기)
import ImcProfileImportModal from './ImcProfileImportModal';
import UnsubscribeSettingModal from './UnsubscribeSettingModal';
import ConfirmModal, { type ConfirmState } from '../ConfirmModal';
import TablePagination from '../common/TablePagination'; // ★ 2026-07-20 목록 공용 페이저
import type { SenderStateView } from '../../lib/alimtalk-catalog';   // ★ C175 B 발신프로필 상태 = 서버 판정
import { ADMIN_TABLE_ONELINE, ADMIN_TR_OPEN, AdminDetailItem, AdminDetailModal, AdminLongText, adminRowOpen } from '../admin/ui/admin-ui'; // ★ 2026-10-20 표 칸 한 줄 · 행 = 상세 창

type ApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

interface Sender {
  id: string;
  company_id: string;
  company_name?: string;
  profile_key: string;
  profile_name: string;
  is_active: boolean;
  yellow_id: string | null;
  admin_phone_number: string | null;
  category_code: string | null;
  category_name_cache: string | null;
  status: string;
  /** ★ 2026-12-03 C175 B — 발신프로필 상태(서버 판정 · 저장 글자 A · NORMAL · DELETED 를 화면이 직접 보지 않는다) */
  state_view?: SenderStateView | null;
  unsubscribe_phone: string | null;
  unsubscribe_auth: string | null;
  top_sender_yn: 'Y' | 'N' | null;
  brand_targeting_yn: 'Y' | 'N' | null;
  registered_at: string | null;
  created_at: string;
  approval_status: ApprovalStatus | null;
  approval_requested_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  reject_reason: string | null;
}

interface Company {
  id: string;
  company_name: string;
}

function getToken() {
  return localStorage.getItem('token') || '';
}

/** 서버 state_view.tone → 칩 색(★ 2026-12-03 C175 B · 옛 저장 글자 열쇠 표 = 저장에 없는 값(DORMANT · BLOCKED)이라 늘 회색 「A」) */
const STATE_TONE_CLS: Record<SenderStateView['tone'], string> = {
  ok:     'bg-emerald-100 text-emerald-700',
  warn:   'bg-amber-100 text-amber-700',
  danger: 'bg-red-100 text-red-700',
  muted:  'bg-gray-100 text-gray-600',
};

const APPROVAL_BADGE: Record<ApprovalStatus, { label: string; cls: string }> = {
  PENDING_APPROVAL: { label: '승인대기', cls: 'bg-yellow-100 text-yellow-700' },
  APPROVED:         { label: '승인',     cls: 'bg-green-100 text-green-700' },
  REJECTED:         { label: '반려',     cls: 'bg-red-100 text-red-700' },
};

type TabKey = 'all' | ApprovalStatus;

const TABS: { key: TabKey; label: string }[] = [
  { key: 'all',               label: '전체' },
  { key: 'PENDING_APPROVAL',  label: '승인대기' },
  { key: 'APPROVED',          label: '승인완료' },
  { key: 'REJECTED',          label: '반려' },
];

interface AlimtalkSendersSectionProps {
  /**
   * ★ 2026-09-14 승인·반려가 끝난 직후 부모가 상단 메뉴 뱃지(발신프로필 승인 대기)를 다시 세게 한다.
   *   60초 주기를 기다리지 않게 하는 즉시 반영 축 — 없으면(독립 페이지) 아무 일도 하지 않는다.
   */
  onChanged?: () => void;
}

export default function AlimtalkSendersSection({ onChanged }: AlimtalkSendersSectionProps = {}) {
  const [senders, setSenders] = useState<Sender[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [showWizard, setShowWizard] = useState(false);
  // ★ 2026-08-04 IMC 계정 → 회사 이관(발신프로필 연결 + 템플릿 가져오기) 모달
  const [showImcImport, setShowImcImport] = useState(false);
  const [unsubTarget, setUnsubTarget] = useState<Sender | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('all');
  const [rejectTarget, setRejectTarget] = useState<Sender | null>(null);
  // ★ 2026-10-20 행을 누르면 상세 창 · 승인 · 반려 · 재승인은 창 안에서(Harold 「클릭하면 모달 · 거기서 승인」) — 같은 처리 함수 · 같은 확인 창 · 같은 반려 창
  const [detail, setDetail] = useState<Sender | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [sRes, cRes] = await Promise.all([
        fetch('/api/alimtalk/senders', {
          headers: { Authorization: `Bearer ${getToken()}` },
        }),
        // ★ 2026-08-04 limit 명시 — `GET /api/companies`는 **기본 limit=20 + created_at DESC**라
        //   파라미터 없이 부르면 최근 20개사만 온다. 이 목록은 발신프로필 등록·IMC 이관에서
        //   "대상 회사 고르기"에 쓰이므로 잘리면 그 회사를 아예 선택할 수 없다(0804 실측: 유에스소프트 누락).
        //   현재 고객사 141개 규모라 1000이면 전량이고, 넘치면 서버가 페이지를 잘라 같은 증상이 다시 보인다.
        fetch('/api/companies?limit=1000', {
          headers: { Authorization: `Bearer ${getToken()}` },
        }),
      ]);
      const sData = await sRes.json();
      if (sRes.ok && sData.success) setSenders(sData.profiles || []);

      const cData = await cRes.json();
      if (cRes.ok) {
        const list = cData.companies || cData.rows || cData || [];
        setCompanies(
          Array.isArray(list)
            ? list.map((c: any) => ({
                id: c.id,
                company_name: c.company_name || c.name || c.id,
              }))
              // ★ 2026-08-04 가나다순 — 서버는 created_at DESC로 준다. 회사가 141개라
              //   등록 역순으로 나열하면 드롭다운에서 특정 회사를 눈으로 못 찾는다.
              .sort((a: any, b: any) => String(a.company_name).localeCompare(String(b.company_name), 'ko'))
            : [],
        );
      }
    } catch (e: any) {
      setToast(e?.message || '로딩 실패');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const syncCategories = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/alimtalk/categories/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await res.json();
      setToast(data.success ? '카테고리 동기화 요청 완료' : data?.error || '실패');
    } catch (e: any) {
      setToast(e?.message || '실패');
    } finally {
      setSyncing(false);
    }
  };

  const syncSenders = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/alimtalk/jobs/sync-sender-status', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await res.json();
      setToast(data.success ? '발신프로필 상태 동기화 완료' : data?.error || '실패');
      load();
    } catch (e: any) {
      setToast(e?.message || '실패');
    } finally {
      setSyncing(false);
    }
  };

  const releaseDormant = (s: Sender) => {
    setConfirm({
      mode: 'warning',
      title: '휴면 해제',
      description: `'${s.profile_name}' 프로필의 휴면을 해제할까요?`,
      confirmLabel: '해제',
      onConfirm: async () => {
        const res = await fetch(`/api/alimtalk/senders/${s.id}/release`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        const data = await res.json();
        setToast(data.success ? '휴면 해제 완료' : data?.error || '실패');
        load();
      },
    });
  };

  /**
   * ★ 2026-09-12 발신 프로필 사용 중지 (직원 접수 4번 · 박성용 과장)
   *   휴머스온에서 장기미사용으로 휴면삭제된 프로필을 우리쪽에서도 못 쓰게 내린다.
   *   ⛔ 지우지 않는다 — 캠페인·템플릿 원장이 이 프로필을 참조한다. 상태만 내리고 기록을 남긴다.
   *   중지 뒤 같은 채널을 다시 등록할 수 있다(채널 중복 검사는 활성 프로필만 본다).
   */
  const disableSender = (s: Sender) => {
    setConfirm({
      mode: 'warning',
      title: '발신프로필 사용 중지',
      description: `'${s.profile_name}'${s.yellow_id ? ` (${s.yellow_id})` : ''} 을 사용 중지합니다.
고객사 화면에서 숨겨지고 발송에 쓸 수 없게 됩니다.
지금까지의 발송·템플릿 기록은 그대로 남고, 같은 채널을 다시 등록할 수 있습니다.`,
      confirmLabel: '사용 중지',
      onConfirm: async () => {
        setSubmittingAction(true);
        try {
          const res = await fetch(`/api/admin/kakao-profiles/${s.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${getToken()}` },
          });
          const data = await res.json();
          setToast(data.success ? '사용 중지 처리 완료' : data?.error || '처리 실패');
          load();
        } catch (e: any) {
          setToast(e?.message || '처리 실패');
        } finally {
          setSubmittingAction(false);
        }
      },
    });
  };

  const approveSender = (s: Sender) => {
    setConfirm({
      mode: 'default',
      title: '발신프로필 승인',
      description: `'${s.profile_name}' 발신프로필을 승인합니다. 계속할까요?`,
      confirmLabel: '승인',
      onConfirm: async () => {
        setSubmittingAction(true);
        try {
          const res = await fetch(`/api/alimtalk/senders/${s.id}/approve`, {
            method: 'PUT',
            headers: { Authorization: `Bearer ${getToken()}` },
          });
          const data = await res.json();
          setToast(data.success ? '승인 처리 완료' : data?.error || '승인 실패');
          load();
          if (data.success) onChanged?.();
        } catch (e: any) {
          setToast(e?.message || '승인 실패');
        } finally {
          setSubmittingAction(false);
        }
      },
    });
  };

  const submitReject = async () => {
    if (!rejectTarget) return;
    const reason = rejectReason.trim();
    if (reason.length < 3) {
      setToast('반려 사유를 3자 이상 입력해주세요');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/alimtalk/senders/${rejectTarget.id}/reject`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${getToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rejectReason: reason }),
      });
      const data = await res.json();
      setToast(data.success ? '반려 처리 완료' : data?.error || '반려 실패');
      setRejectTarget(null);
      setRejectReason('');
      load();
      if (data.success) onChanged?.();
    } catch (e: any) {
      setToast(e?.message || '반려 실패');
    } finally {
      setSubmittingAction(false);
    }
  };

  const counts = useMemo(() => {
    const c: Record<TabKey, number> = {
      all: senders.length,
      PENDING_APPROVAL: 0,
      APPROVED: 0,
      REJECTED: 0,
    };
    senders.forEach((s) => {
      const k = (s.approval_status || 'PENDING_APPROVAL') as ApprovalStatus;
      c[k] = (c[k] || 0) + 1;
    });
    return c;
  }, [senders]);

  // ★ 2026-07-22 발신프로필 검색(#2 슈퍼관리자) — 프로필명·회사명·키 + ★2026-07-30 채널ID(yellow_id, 서수란 접수)
  const [senderSearch, setSenderSearch] = useState('');

  const filtered = useMemo(() => {
    const byTab = tab === 'all' ? senders : senders.filter(
      (s) => (s.approval_status || 'PENDING_APPROVAL') === tab,
    );
    const kw = senderSearch.trim().toLowerCase();
    if (!kw) return byTab;
    return byTab.filter((s) =>
      String(s.profile_name || '').toLowerCase().includes(kw) ||
      String(s.company_name || '').toLowerCase().includes(kw) ||
      String(s.profile_key || '').toLowerCase().includes(kw) ||
      String(s.yellow_id || '').toLowerCase().includes(kw));
  }, [senders, tab, senderSearch]);

  // ★ 2026-07-20: 이관으로 프로필이 199개가 되어 전량 렌더는 세로 스크롤이 과함 → 10개씩 페이징
  //   (템플릿 목록·고객사 목록과 동일 기준 — 행이 여러 줄이라 20건은 여전히 길다)
  const [page, setPage] = useState(1);
  const perPage = 10;
  useEffect(() => {
    setPage(1);
  }, [tab, senders.length, senderSearch]);
  const paged = useMemo(
    () => filtered.slice((page - 1) * perPage, page * perPage),
    [filtered, page],
  );

  return (
    <div className="bg-white rounded-lg shadow">
      <ConfirmModal state={confirm} onClose={() => setConfirm(null)} />
      {/* 섹션 헤더 */}
      <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">발신 프로필 관리</h2>
          <p className="text-xs text-gray-500 mt-1">
            알림톡 발신프로필 · 등록 요청 → 슈퍼관리자 승인 → 회사 전체 공유
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <input
            type="text"
            value={senderSearch}
            onChange={(e) => setSenderSearch(e.target.value)}
            placeholder="프로필·회사·키·채널ID 검색"
            className="px-2.5 py-1.5 text-sm border border-gray-300 rounded-lg w-44 focus:outline-none focus:border-green-400 placeholder:text-gray-400"
          />
          <button
            type="button"
            onClick={syncCategories}
            disabled={syncing}
            className="whitespace-nowrap px-3 py-1.5 text-[13px] bg-amber-100 hover:bg-amber-200 text-amber-700 rounded-lg disabled:opacity-50"
          >
            카테고리 동기화
          </button>
          <button
            type="button"
            onClick={syncSenders}
            disabled={syncing}
            className="whitespace-nowrap px-3 py-1.5 text-[13px] bg-emerald-100 hover:bg-emerald-200 text-emerald-700 rounded-lg disabled:opacity-50"
          >
            상태 동기화
          </button>
          {/* ★ 2026-08-04 딜러 이관(다우 → 휴머스온) 후 우리 쪽으로 자산을 들여오는 경로.
              백엔드 3개(senders/imc 검색 · senders/import 연결 · templates/import 가져오기)는
              0714~0730에 이미 있었는데 화면이 없어 이관마다 사람이 직접 호출해야 했다. */}
          <button
            type="button"
            onClick={() => setShowImcImport(true)}
            className="whitespace-nowrap px-3 py-1.5 text-[13px] bg-violet-100 hover:bg-violet-200 text-violet-700 rounded-lg"
          >
            IMC에서 가져오기
          </button>
          <button
            type="button"
            onClick={() => setShowWizard(true)}
            className="px-3 py-1.5 text-sm bg-green-600 hover:bg-green-700 text-white rounded-lg"
          >
            + 발신프로필 등록
          </button>
        </div>
      </div>

      <div className="px-6 py-4">
        {/* 승인 상태 탭 */}
        <div className="mb-4 flex gap-2">
          {TABS.map((t) => {
            const count = counts[t.key];
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${
                  active
                    ? 'bg-green-600 text-white border-green-600'
                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                }`}
              >
                {t.label}
                <span
                  className={`ml-1.5 text-[11px] px-1.5 py-0.5 rounded ${
                    active ? 'bg-white/20' : 'bg-gray-100 text-gray-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <p className="text-center text-sm text-gray-400 py-10">로딩 중...</p>
        ) : filtered.length === 0 ? (
          <div className="bg-gray-50 rounded-xl p-12 text-center border border-gray-200">
            <p className="text-sm text-gray-500">
              {tab === 'all'
                ? '등록된 발신프로필이 없습니다.'
                : `'${TABS.find((t) => t.key === tab)?.label}' 상태인 발신프로필이 없습니다.`}
            </p>
            {tab === 'all' && (
              <button
                type="button"
                onClick={() => setShowWizard(true)}
                className="mt-4 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm"
              >
                첫 발신프로필 등록
              </button>
            )}
          </div>
        ) : (
          <div className="border border-gray-200 rounded-xl overflow-x-auto">
            <table className={`w-full text-sm ${ADMIN_TABLE_ONELINE}`}>
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="text-left px-4 py-2">회사</th>
                  <th className="text-left px-4 py-2">프로필</th>
                  <th className="text-left px-4 py-2">채널ID</th>
                  <th className="text-left px-4 py-2">카테고리</th>
                  <th className="text-center px-4 py-2">승인</th>
                  <th className="text-center px-4 py-2">상태</th>
                  <th className="text-center px-4 py-2">080</th>
                  <th className="text-center px-4 py-2">브랜드M/N</th>
                  <th className="text-right px-4 py-2">관리</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((s) => {
                  const approval = (s.approval_status ||
                    'PENDING_APPROVAL') as ApprovalStatus;
                  const approvalBadge = APPROVAL_BADGE[approval];
                  return (
                    <tr
                      key={s.id}
                      {...adminRowOpen(() => setDetail(s))}
                      className={`border-t border-gray-100 align-top ${ADMIN_TR_OPEN}`}
                    >
                      <td className="px-4 py-2 text-xs text-gray-600">
                        <AdminLongText text={s.company_name || s.company_id.slice(0, 8)} max={160} rowOpens />
                      </td>
                      <td className="px-4 py-2">
                        <AdminLongText text={s.profile_name} max={200} rowOpens className="font-medium text-gray-900" />
                        <div className="text-[11px] text-gray-400 font-mono">
                          {s.profile_key?.slice(0, 20)}...
                        </div>
                        {approval === 'REJECTED' && s.reject_reason && (
                          <AdminLongText text={`반려: ${s.reject_reason}`} max={200} rowOpens className="text-[11px] text-red-600 mt-0.5" />
                        )}
                      </td>
                      <td className="px-4 py-2 text-xs font-mono text-gray-600">
                        {s.yellow_id || '-'}
                      </td>
                      <td className="px-4 py-2 text-xs text-gray-600">
                        <AdminLongText text={s.category_name_cache || s.category_code} max={140} rowOpens />
                      </td>
                      <td className="text-center px-4 py-2">
                        <span
                          className={`inline-block text-[11px] px-2 py-0.5 rounded ${approvalBadge.cls}`}
                        >
                          {approvalBadge.label}
                        </span>
                      </td>
                      <td className="text-center px-4 py-2">
                        <span
                          className={`inline-block text-[11px] px-2 py-0.5 rounded ${
                            s.state_view ? STATE_TONE_CLS[s.state_view.tone] : 'bg-gray-100 text-gray-500'
                          }`}
                        >
                          {s.state_view?.label ?? '-'}
                        </span>
                      </td>
                      <td className="text-center px-4 py-2 text-xs">
                        {s.unsubscribe_phone ? (
                          <span className="text-emerald-600">설정됨</span>
                        ) : (
                          <span className="text-gray-300">미설정</span>
                        )}
                      </td>
                      <td className="text-center px-4 py-2 text-xs">
                        {s.brand_targeting_yn === 'Y' ? '✓' : '-'}
                      </td>
                      <td className="text-right px-4 py-2 space-x-1 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {(approval === 'PENDING_APPROVAL' || approval === 'REJECTED') && (
                          <button
                            type="button"
                            onClick={() => setDetail(s)}
                            className="text-[11px] px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded"
                          >
                            {approval === 'PENDING_APPROVAL' ? '승인 · 반려' : '재승인'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setUnsubTarget(s)}
                          className="text-[11px] px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded"
                        >
                          080 설정
                        </button>
                        {s.state_view?.releasable === 'sender' && (
                          <button
                            type="button"
                            onClick={() => releaseDormant(s)}
                            className="text-[11px] px-2 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded"
                          >
                            휴면해제
                          </button>
                        )}
                        {s.is_active === false ? (
                          <span className="text-[11px] px-2 py-0.5 bg-gray-200 text-gray-600 rounded">사용불가</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => disableSender(s)}
                            disabled={submittingAction}
                            className="text-[11px] px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded disabled:opacity-50"
                          >
                            사용 중지
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <TablePagination
              total={filtered.length}
              page={page}
              perPage={perPage}
              onChange={setPage}
            />
          </div>
        )}
      </div>

      {/* 등록 Wizard */}
      {showWizard && (
        <SenderRegistrationWizard
          companies={companies}
          onClose={() => setShowWizard(false)}
          onSuccess={() => {
            setShowWizard(false);
            setToast('발신프로필 등록 완료');
            load();
          }}
        />
      )}

      {/* ★ 2026-08-04 IMC 이관 — 연결·가져오기가 반영되면 목록을 다시 읽는다 */}
      {showImcImport && (
        <ImcProfileImportModal
          companies={companies}
          onClose={() => setShowImcImport(false)}
          onDone={(msg) => { setToast(msg); load(); }}
        />
      )}

      {unsubTarget && (
        <UnsubscribeSettingModal
          profile={unsubTarget}
          onClose={() => setUnsubTarget(null)}
          onSuccess={() => {
            setUnsubTarget(null);
            setToast('080 설정 완료');
            load();
          }}
        />
      )}

      {/* ★ 2026-10-20 행 상세 창 — 승인 · 반려 · 재승인은 여기서(같은 확인 창 · 같은 반려 창으로 넘긴다) */}
      {detail && (() => {
        const ap = (detail.approval_status || 'PENDING_APPROVAL') as ApprovalStatus;
        return (
          <AdminDetailModal
            title={`발신프로필 · ${detail.profile_name}`}
            onClose={() => setDetail(null)}
            footer={ap === 'PENDING_APPROVAL' ? (
              <div className="flex gap-2">
                <button type="button" disabled={submittingAction} onClick={() => { const s = detail; setDetail(null); setRejectTarget(s); setRejectReason(''); }}
                  className="flex-1 h-9 rounded-lg border border-red-200 bg-white text-red-700 text-[13px] font-medium hover:bg-red-50 disabled:opacity-50">반려</button>
                <button type="button" disabled={submittingAction} onClick={() => { const s = detail; setDetail(null); approveSender(s); }}
                  className="flex-1 h-9 rounded-lg bg-green-600 text-white text-[13px] font-medium hover:bg-green-700 disabled:opacity-50">승인</button>
              </div>
            ) : ap === 'REJECTED' ? (
              <button type="button" disabled={submittingAction} onClick={() => { const s = detail; setDetail(null); approveSender(s); }}
                className="w-full h-9 rounded-lg bg-green-600 text-white text-[13px] font-medium hover:bg-green-700 disabled:opacity-50">재승인</button>
            ) : undefined}
          >
            <dl>
              <AdminDetailItem label="회사">{detail.company_name || detail.company_id.slice(0, 8)}</AdminDetailItem>
              <AdminDetailItem label="프로필">{detail.profile_name}</AdminDetailItem>
              <AdminDetailItem label="프로필 키"><span className="font-mono text-xs">{detail.profile_key || '-'}</span></AdminDetailItem>
              <AdminDetailItem label="채널ID"><span className="font-mono">{detail.yellow_id || '-'}</span></AdminDetailItem>
              <AdminDetailItem label="카테고리">{detail.category_name_cache || detail.category_code || '-'}</AdminDetailItem>
              <AdminDetailItem label="승인"><span className={`inline-block text-[11px] px-2 py-0.5 rounded ${APPROVAL_BADGE[ap].cls}`}>{APPROVAL_BADGE[ap].label}</span></AdminDetailItem>
              <AdminDetailItem label="상태">{detail.state_view?.label ?? '-'}</AdminDetailItem>
              <AdminDetailItem label="080">{detail.unsubscribe_phone || '미설정'}</AdminDetailItem>
              <AdminDetailItem label="브랜드M/N">{detail.brand_targeting_yn === 'Y' ? '사용' : '-'}</AdminDetailItem>
              {detail.reject_reason && <AdminDetailItem label="반려 사유"><span className="text-red-600">{detail.reject_reason}</span></AdminDetailItem>}
            </dl>
          </AdminDetailModal>
        );
      })()}

      {/* 반려 사유 입력 모달 */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-gray-900 mb-2">
              발신프로필 반려
            </h2>
            <p className="text-sm text-gray-500 mb-4">
              <span className="font-medium text-gray-700">
                {rejectTarget.profile_name}
              </span>
              <span className="mx-1">·</span>
              {rejectTarget.company_name || rejectTarget.company_id.slice(0, 8)}
            </p>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              반려 사유 <span className="text-red-500">*</span>
            </label>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={4}
              placeholder="반려 사유를 3자 이상 입력해주세요 (고객사에게 전달됩니다)"
              className="w-full border border-gray-300 rounded-lg p-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
              maxLength={500}
            />
            <div className="text-right text-[11px] text-gray-400 mt-1">
              {rejectReason.length} / 500
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => {
                  setRejectTarget(null);
                  setRejectReason('');
                }}
                disabled={submittingAction}
                className="px-4 py-2 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={submitReject}
                disabled={submittingAction || rejectReason.trim().length < 3}
                className="px-4 py-2 text-sm bg-red-500 hover:bg-red-600 text-white rounded-lg disabled:opacity-50"
              >
                반려
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className="fixed bottom-6 right-6 bg-gray-900 text-white text-sm px-4 py-2 rounded-lg shadow-lg z-[10000] cursor-pointer"
          onClick={() => setToast(null)}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
