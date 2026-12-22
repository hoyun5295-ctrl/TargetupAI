import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AD_BRANCHES, AD_BRANCH_LABEL, AdBranch } from '../utils/ad-branch';   // ★ 2026-11-06 C110 광고 갈래(서버 사본)
import { useAuthStore } from '../stores/authStore';
import { formatPhoneNumber, formatDate } from '../utils/formatDate';
import { OPT080_LOCKED_TEXT } from '../constants/opt080';
import IdentityVerifyModal from '../components/IdentityVerifyModal';
import { POLICY_ENFORCE_DATE_TEXT, isPolicyEnforced } from '../constants/sendAuthPolicy';
import { COMPANY_PHONE } from '../constants/company';
import { brandFailText, pickChanged, skippedNotice, type BrandSkip } from '../utils/brand-form';   // ★ 2026-12-16 C190 브랜드 두 칸 = 범위 주소(/v2)
import {
  Building2, Users, PhoneCall, Wallet, Clock, ArrowLeft, Trash2, Plus,
  Save, CheckCircle2, XCircle, ChevronLeft, ChevronRight, ShieldCheck,
} from 'lucide-react';

const inputCls =
  'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-800 outline-none transition placeholder:text-neutral-300 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';
const disabledInputCls =
  'w-full rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-2 text-sm text-neutral-400 outline-none cursor-not-allowed';
const labelCls = 'mb-1.5 block text-xs font-medium text-neutral-500';
// ★ 2026-12-16 C190 업종(business_type) 고르기 목록 · 잠겼을 때 읽기 전용 글자도 이 이름(목록에 없는 값 = 받은 글자 그대로)
const BUSINESS_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: 'cosmetics', label: '화장품' }, { value: 'food', label: '식품' }, { value: 'fashion', label: '패션' },
  { value: 'education', label: '교육' }, { value: 'healthcare', label: '헬스케어' }, { value: 'other', label: '기타' },
];
const BRAND_LOCK_NOTE: Record<'companies' | 'account', string> = {
  companies: '관리자만 바꿀 수 있어요.',
  account: `정산에 등록된 이 계정의 사업자 정보예요. 바꾸려면 고객센터(${COMPANY_PHONE})로 알려 주세요.`,
};

export default function Settings() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const isAdmin = user?.userType === 'company_admin';
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // ★ 2026-12-16 C190 구현 1R #2 — 설정을 한 번이라도 서버 값으로 채웠는가(못 읽은 채 저장 = 기본값이 회사 설정을 덮는다 → 저장 막음)
  const [loaded, setLoaded] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [managerContacts, setManagerContacts] = useState<{id?: string, phone: string, name: string}[]>([]);
  const [callbackNumbers, setCallbackNumbers] = useState<{id: string, phone: string, label: string, is_default: boolean, store_code?: string, store_name?: string}[]>([]);
  const [callbackPage, setCallbackPage] = useState(0);
  const callbackPageSize = 5;
  // ★ 2026-10-02 계정 담당자(담당자 본인인증).
  //   ★ 2026-10-03 카드는 고객사 계정이면 항상 그린다(visible). enabled = 이 계정에서 본인인증으로 바꿀 수 있는가(버튼을 여는 값)
  const [identityInfo, setIdentityInfo] = useState<{
    visible?: boolean; enabled: boolean; name?: string | null; maskedPhone?: string | null; verifiedAt?: string | null;
  } | null>(null);
  const [showIdentityChange, setShowIdentityChange] = useState(false);

  // 토스트
  const [toast, setToast] = useState<{show: boolean, type: 'success' | 'error', message: string}>({show: false, type: 'success', message: ''});

  const [settings, setSettings] = useState({
    brand_name: '',
    business_type: '',
    reject_number: '',
    monthly_budget: 1000000,
    cost_per_sms: 9.9,
    cost_per_lms: 27,
    cost_per_mms: 50,
    cost_per_kakao: 7.5,
    send_start_hour: 9,
    send_end_hour: 20,
    holiday_send_allowed: false,
    target_strategy: 'balanced',
    cross_category_allowed: true,
    approval_required: false,
    // ★ 2026-07-05 발송 피로도 보호 — null = 비활성(제한 없음). 둘 다 설정해야 동작.
    fatigue_cap_days: null as number | null,
    fatigue_cap_max: null as number | null,
    // ★ 2026-08-04 여정 진행 중 고객 제외(자동마케팅) — 기본 꺼짐(겹침 허용)
    automarketing_exclude_journey: false,
    // ★ 2026-11-06 C110 광고 관문 — null = 꺼짐 · ad_gate_ready 거짓(서버 DDL 전) = 이 묶음은 저장하지 않는다
    ad_gate_ready: false,
    // ★ 2026-11-07 C113 D1 — 요금제를 쓰는 회사만 참(서버 판정 한 곳) · 거짓이면 대조군 · 우선순위 칸을 그리지도 보내지도 않는다
    ad_gate_allowed: false,
    global_holdout_pct: null as number | null,
    global_holdout_since: null as string | null,
    campaign_holdout_pct: null as number | null,
    send_priority_order: null as AdBranch[] | null,
  });
  // ★ 2026-12-16 C190 브랜드 두 칸 — 불러온 값(바뀐 칸만 brand_changes 로) · 바꿀 수 있는 칸 · 사업자 출처(서버 판정 · isAdmin 으로 정하지 않는다)
  const [brandBase, setBrandBase] = useState<{ brand_name: string; business_type: string }>({ brand_name: '', business_type: '' });
  const [brandEditable, setBrandEditable] = useState<string[]>([]);
  const [brandLegalSource, setBrandLegalSource] = useState<'companies' | 'account'>('companies');

  useEffect(() => {
    loadSettings();
  }, []);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ show: true, type, message });
    setTimeout(() => setToast({ show: false, type: 'success', message: '' }), 3000);
  };

  // ★ 2026-12-16 C190 구현 3R — 브랜드 두 칸 상태(표시 값 · 비교 기준 · 바꿀 수 있는 칸 · 사업자 출처) = 서버 보기 하나를 한 번에(불러오기 · 저장 답 같은 함수)
  const applyBrandView = (v: { brand_name?: string | null; business_type?: string | null; brand_editable?: unknown; brand_legal_source?: unknown }) => {
    const two = { brand_name: v.brand_name ?? '', business_type: v.business_type ?? '' };
    setSettings((prev) => ({ ...prev, ...two }));
    setBrandBase(two);
    setBrandEditable(Array.isArray(v.brand_editable) ? v.brand_editable : []);
    setBrandLegalSource(v.brand_legal_source === 'account' ? 'account' : 'companies');
  };

  const loadSettings = async () => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/companies/settings/v2', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      // 설정 읽기 실패(새 화면이 옛 서버에 닿은 404 등) = 알림 · 설정 칸 · 브랜드 칸은 채우지 않는다(브랜드 칸 = 잠김) · 아래 목록 읽기는 그대로
      if (!res.ok) showToast('error', brandFailText(res.status, data));
      if (data) {
        const { manager_phones, manager_phone, callback_auth_phone, callback_auth_verified, brand_editable, brand_legal_source, ...rest } = data;
        if (res.ok) {
          setSettings((prev) => ({ ...prev, ...rest }));
          applyBrandView({ brand_name: rest.brand_name, business_type: rest.business_type, brand_editable, brand_legal_source });
          setLoaded(true);
        }
        // 담당자 사전수신 목록
        const tcRes = await fetch('/api/test-contacts', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const tcData = await tcRes.json();
        if (tcData.success) {
          setManagerContacts(tcData.contacts || []);
        }
      }

      // 회신번호 목록
      const cbRes = await fetch('/api/companies/callback-numbers', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const cbData = await cbRes.json();
      if (cbData.success) {
        setCallbackNumbers(cbData.numbers || []);
      }

      await loadIdentityInfo();

    } catch (error) {
      console.error('설정 로드 실패:', error);
      showToast('error', '설정을 불러오지 못했어요. 새로 고침해 주세요.');
    } finally {
      setLoading(false);
    }
  };

  // ★ 2026-10-02 계정 담당자 카드 — 조회가 실패하면 카드를 그리지 않는다(옛 서버 응답에는 visible이 없어 역시 안 그린다)
  const loadIdentityInfo = async () => {
    try {
      const res = await fetch('/api/auth/identity/me', {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      setIdentityInfo(res.ok ? await res.json() : null);
    } catch {
      setIdentityInfo(null);
    }
  };

  const handleSave = async () => {
    if (!loaded) return;   // 못 읽은 화면의 기본값으로 저장하지 않는다(단추도 잠김)
    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/companies/settings/v2', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        // ★ 2026-11-06 C110 — 서버 칸이 준비 전이면 광고 관문 묶음을 보내지 않는다(보내면 503) · 읽기 전용 칸은 빼고 보낸다
        //   ★ 2026-12-16 C190 브랜드명 · 업종 = 몸 바로 아래에서 빼고 불러온 값에서 바뀐 칸만 brand_changes 로(바꿀 수 있는 칸 안)
        body: JSON.stringify((() => {
          const { ad_gate_ready, ad_gate_allowed, global_holdout_since, global_holdout_pct, campaign_holdout_pct, reject_number, send_priority_order, brand_name, business_type, ...rest } = settings;
          void global_holdout_since; void reject_number;
          const brandChanges = pickChanged(brandBase, { brand_name, business_type }, (k) => brandEditable.includes(k));
          const body: Record<string, unknown> = ad_gate_ready && ad_gate_allowed ? { ...rest, global_holdout_pct, campaign_holdout_pct, send_priority_order } : { ...rest };
          if (Object.keys(brandChanges).length) body.brand_changes = brandChanges;
          return body;
        })()),
      });
      const data = await res.json().catch(() => ({}));
      // ★ 2026-11-06 C110 — 실패 응답(400 순서 오류 · 503 준비 전)을 성공으로 그리지 않는다
      if (!res.ok) { showToast('error', brandFailText(res.status, data)); return; }
      const notice = skippedNotice(data?.skipped as BrandSkip[] | undefined);
      showToast('success', notice || data.message || '저장 완료');
      // ★ 2026-12-16 C190 구현 2R #2 · 3R — 브랜드를 보냈으면 저장 답의 서버 보기로 두 칸 상태 전부(값 · 기준 · 잠금 · 출처)를 바꾼다(다시 읽기 성공에 기대지 않는다 · 저장 중엔 두 칸이 잠겨 그사이 입력 0) · 안 보냈으면 서버 그대로라 그대로
      if (data?.brand) applyBrandView(data.brand);
      // 광고 관문을 쓰는 회사 = 종전처럼 저장 뒤 서버 값을 다시 읽어 화면에(새 비교 기간 시작일 · 서버가 정수로 고쳐 저장한 비율 등)
      //   ★ 2026-12-16 C190 구현 4R · 5R — 다시 읽기가 끝날 때까지 저장 잠금을 유지한다(잠금이 풀린 뒤 친 브랜드 값을 다시 읽기가 덮는 길 0 · 다시 읽기 실패 = 브랜드 상태는 위 저장 답 그대로)
      if (settings.ad_gate_ready && settings.ad_gate_allowed) await loadSettings();
    } catch (error) {
      showToast('error', '저장 실패');
    } finally {
      setSaving(false);
    }
  };

  // 담당자 번호 포맷 — ★ D123 P6: 인라인 제거 → formatPhoneNumber 컨트롤타워 사용
  const formatPhone = formatPhoneNumber;

  // 사전수신 번호 추가
  const handleAddPhone = async () => {
    const cleaned = newPhone.replace(/\D/g, '');
    if (cleaned.length < 10 || cleaned.length > 11) {
      showToast('error', '올바른 전화번호를 입력해주세요');
      return;
    }
    const token = localStorage.getItem('token');
    const res = await fetch('/api/test-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: newName.trim(), phone: cleaned }),
    });
    const data = await res.json();
    if (data.success) {
      setManagerContacts([...managerContacts, data.contact]);
      setNewPhone('');
      setNewName('');
    } else {
      showToast('error', data.error || '추가 실패');
    }
  };

  // 사전수신 담당자 삭제
  const handleRemovePhone = async (id: string) => {
    const token = localStorage.getItem('token');
    const res = await fetch(`/api/test-contacts/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (data.success) {
      setManagerContacts(managerContacts.filter((c) => c.id !== id));
    } else {
      showToast('error', data.error || '삭제 실패');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-50 text-[13px] text-neutral-500">
        불러오는 중...
      </div>
    );
  }

  const totalCbPages = Math.ceil(callbackNumbers.length / callbackPageSize);

  return (
    <div className="min-h-screen bg-neutral-50">
      {/* sticky 헤더 */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600">
              <Building2 className="h-[18px] w-[18px] text-white" />
            </div>
            <div>
              <h1 className="text-[17px] font-bold leading-tight tracking-[-0.03em] text-neutral-900">회사 설정</h1>
              <p className="mt-0.5 text-[12.5px] text-neutral-500">브랜드 · 발송 · 요금 환경</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => navigate('/')} className="flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-700">
              <ArrowLeft className="h-3.5 w-3.5" /> 대시보드
            </button>
            <button onClick={handleSave} disabled={saving || !loaded} className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50">
              <Save className="h-3.5 w-3.5" /> {saving ? '저장 중...' : '저장'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-6">
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">

          {/* 기본 정보 */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-100 text-neutral-500"><Building2 className="h-[18px] w-[18px]" /></div>
              <div>
                <h2 className="text-sm font-semibold text-neutral-900">기본 정보</h2>
                <p className="text-[11px] text-neutral-400">브랜드명 · 업종 · 수신거부번호</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>브랜드명</label>
                <input type="text" value={settings.brand_name || ''} disabled={saving || !brandEditable.includes('brand_name')} onChange={(e) => setSettings({ ...settings, brand_name: e.target.value })} className={brandEditable.includes('brand_name') ? inputCls : disabledInputCls} placeholder="예: 타겟업" />
              </div>
              <div>
                <label className={labelCls}>업종</label>
                {brandEditable.includes('business_type') ? (
                  <select value={settings.business_type || ''} disabled={saving} onChange={(e) => setSettings({ ...settings, business_type: e.target.value })} className={inputCls}>
                    <option value="">선택</option>
                    {BUSINESS_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : (
                  <>
                    <div className={`${disabledInputCls} break-keep`}>{BUSINESS_TYPE_OPTIONS.find((o) => o.value === settings.business_type)?.label || settings.business_type || '없음'}</div>
                    <p className="mt-1 text-[11px] text-neutral-400 break-keep">{BRAND_LOCK_NOTE[brandLegalSource]}</p>
                  </>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>080 수신거부번호</label>
                {/* ★ 2026-12-22 C201 ④ 임은지 접수 — 080 은 한줄로 슈퍼관리자만 넣는다(수신거부 전화가 이 번호로 매칭) · 보이는 값 = 이 계정 발송에 붙는 번호 */}
                <div className={`${disabledInputCls} tabular-nums`}>{settings.reject_number ? formatPhoneNumber(settings.reject_number) : '등록된 번호 없음'}</div>
                <p className="mt-1 text-[11px] text-neutral-400 break-keep">{OPT080_LOCKED_TEXT}</p>
              </div>
            </div>
          </section>

          {/* ★ 2026-10-02 계정 담당자(전송자격인증 2.1 ①-1 · 3.4 ② · ③).
              ★ 2026-10-03 고객사 계정이면 항상 보인다 — 지금 등록된 담당자를 보여 주고, 변경은 본인인증이 열린 계정에서만 된다.
              이름·번호를 손으로 고치는 칸은 없다. 바꾸려면 새 담당자가 본인 휴대폰으로 인증한다 */}
          {identityInfo?.visible && (
            <section className="rounded-2xl border border-neutral-200 bg-white p-5">
              <div className="mb-4 flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-100 text-neutral-500"><ShieldCheck className="h-[18px] w-[18px]" /></div>
                <div>
                  <h2 className="text-sm font-semibold text-neutral-900">계정 담당자</h2>
                  <p className="text-[11px] text-neutral-400">이 계정 담당자 · 로그인 인증번호를 받는 휴대폰</p>
                </div>
              </div>

              {identityInfo.maskedPhone ? (
                <div className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 ${
                  identityInfo.verifiedAt ? 'border-emerald-100 bg-emerald-50/60' : 'border-neutral-200 bg-neutral-50'
                }`}>
                  <span className="min-w-0 flex-1 truncate text-sm text-neutral-700">
                    <b className="font-semibold text-neutral-800">{identityInfo.name || '담당자'}</b>
                    <span className="ml-1.5 tabular-nums text-neutral-500">{identityInfo.maskedPhone}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-neutral-500">
                    {identityInfo.verifiedAt ? `${formatDate(identityInfo.verifiedAt)} 인증` : '본인인증 전'}
                  </span>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-neutral-300 py-6 text-center text-[12.5px] text-neutral-500">등록된 담당자가 없습니다</div>
              )}

              {identityInfo.enabled ? (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-[11px] leading-relaxed text-neutral-500">
                    담당자가 바뀌면 새 담당자 본인의 휴대폰으로 인증해 주세요. 계정 하나에 번호는 하나만 등록됩니다.
                  </p>
                  <button
                    onClick={() => setShowIdentityChange(true)}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> {identityInfo.verifiedAt ? '담당자 변경' : '본인인증'}
                  </button>
                </div>
              ) : (
                <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-relaxed text-neutral-500">
                  <ShieldCheck className="mt-[2px] h-3.5 w-3.5 shrink-0 text-neutral-400" />
                  {isPolicyEnforced()
                    ? '본인인증으로 담당자를 변경하는 기능을 준비하고 있습니다.'
                    : `${POLICY_ENFORCE_DATE_TEXT}부터 본인인증으로 변경할 수 있습니다.`}
                </p>
              )}
            </section>
          )}

          {/* ★ 2026-10-29 보안 점검 기록 다시 보기(고객 보안 공지 설계서 §4 결정 3) */}
          <button
            type="button"
            onClick={() => navigate('/security-report')}
            className="flex w-full items-center gap-2.5 rounded-2xl border border-neutral-200 bg-white px-5 py-3.5 text-left text-[13px] text-neutral-700 transition hover:bg-neutral-50"
          >
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="flex-1"><b className="font-semibold text-neutral-900">보안 점검 기록</b> 2026년 10월 PHP, Node.js 취약점 공지에 대한 점검과 조치</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400" />
          </button>

          {/* 담당자 사전수신 */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-100 text-neutral-500"><Users className="h-[18px] w-[18px]" /></div>
              <div>
                <h2 className="text-sm font-semibold text-neutral-900">담당자 사전수신</h2>
                <p className="text-[11px] text-neutral-400">발송 전 담당자 전원에게 테스트 문자 발송</p>
              </div>
            </div>

            {managerContacts.length > 0 ? (
              <div className="mb-3 space-y-1.5">
                {managerContacts.map((contact, idx) => (
                  <div key={contact.id || contact.phone} className="flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/60 px-3 py-2">
                    <span className="flex-1 truncate text-sm text-neutral-700">
                      <b className="font-semibold text-neutral-800">{contact.name || `담당자 ${idx + 1}`}</b>
                      <span className="ml-1.5 tabular-nums text-neutral-500">{formatPhone(contact.phone)}</span>
                    </span>
                    <button onClick={() => contact.id && handleRemovePhone(contact.id)} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-rose-500 transition hover:bg-rose-50">
                      <Trash2 className="h-3.5 w-3.5" /> 삭제
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mb-3 rounded-lg border border-dashed border-neutral-300 py-7 text-center text-[12.5px] text-neutral-500">등록된 담당자가 없습니다</div>
            )}

            <div className="flex items-end gap-2">
              <div className="w-24 shrink-0">
                <label className={labelCls}>이름</label>
                <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} className={inputCls} placeholder="홍길동" />
              </div>
              <div className="flex-1">
                <label className={labelCls}>전화번호</label>
                <input type="text" value={newPhone} onChange={(e) => setNewPhone(e.target.value.replace(/[^\d-]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') handleAddPhone(); }} className={inputCls} placeholder="01012345678" />
              </div>
              <button onClick={handleAddPhone} disabled={!newPhone.replace(/\D/g, '')} className="flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-40">
                <Plus className="h-3.5 w-3.5" /> 추가
              </button>
            </div>
          </section>

          {/* 등록 회신번호 (읽기전용) */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-100 text-neutral-500"><PhoneCall className="h-[18px] w-[18px]" /></div>
              <div>
                <h2 className="text-sm font-semibold text-neutral-900">등록 회신번호</h2>
                <p className="text-[11px] text-neutral-400">승인된 발신번호 · 신규 등록은 '발신번호 관리'</p>
              </div>
            </div>

            {callbackNumbers.length > 0 ? (
              <div className="space-y-1.5">
                {callbackNumbers.slice(callbackPage * callbackPageSize, (callbackPage + 1) * callbackPageSize).map((cb) => (
                  <div key={cb.id} className="flex items-center gap-2 rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-2">
                    <span className="flex-1 truncate text-sm tabular-nums text-neutral-700">
                      {cb.phone}
                      {cb.store_name && <span className="ml-1.5 text-[12px] text-neutral-500">({cb.store_name})</span>}
                      {!cb.store_name && cb.label && <span className="ml-1.5 text-[12px] text-neutral-500">({cb.label})</span>}
                    </span>
                    {cb.is_default && <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-white">기본</span>}
                  </div>
                ))}
                {totalCbPages > 1 && (
                  <div className="flex items-center justify-center gap-1 pt-2">
                    <button onClick={() => setCallbackPage(p => Math.max(0, p - 1))} disabled={callbackPage === 0} className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-neutral-100 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
                    <span className="px-1 text-[12px] tabular-nums text-neutral-500">{callbackPage + 1} / {totalCbPages}</span>
                    <button onClick={() => setCallbackPage(p => Math.min(totalCbPages - 1, p + 1))} disabled={callbackPage >= totalCbPages - 1} className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-neutral-100 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-neutral-200 py-6 text-center text-xs text-neutral-400">
                등록된 회신번호가 없습니다<br />
                <span className="text-[11px]">관리 메뉴에서 발신번호 등록을 신청해주세요</span>
              </div>
            )}
          </section>

          {/* 요금 설정 — 관리자만 */}
          {isAdmin && (
            <section className="rounded-2xl border border-neutral-200 bg-white p-5">
              <div className="mb-4 flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-100 text-neutral-500"><Wallet className="h-[18px] w-[18px]" /></div>
                <div>
                  <h2 className="text-sm font-semibold text-neutral-900">요금 설정</h2>
                  <p className="text-[11px] text-neutral-400">월 예산은 직접, 단가는 관리자 설정</p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>월 예산 <span className="text-neutral-300">(원)</span></label>
                  <input type="number" value={settings.monthly_budget} onChange={(e) => setSettings({ ...settings, monthly_budget: Number(e.target.value) })} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>SMS 단가 <span className="text-neutral-300">(원)</span></label>
                  <input type="number" step="0.1" value={settings.cost_per_sms} disabled className={disabledInputCls} />
                </div>
                <div>
                  <label className={labelCls}>LMS 단가 <span className="text-neutral-300">(원)</span></label>
                  <input type="number" step="0.1" value={settings.cost_per_lms} disabled className={disabledInputCls} />
                </div>
                <div>
                  <label className={labelCls}>MMS 단가 <span className="text-neutral-300">(원)</span></label>
                  <input type="number" step="0.1" value={settings.cost_per_mms} disabled className={disabledInputCls} />
                </div>
                <div>
                  <label className={labelCls}>카카오 단가 <span className="text-neutral-300">(원)</span></label>
                  <input type="number" step="0.1" value={settings.cost_per_kakao} disabled className={disabledInputCls} />
                </div>
              </div>
              <p className="mt-2.5 text-[12px] text-neutral-500">※ 단가는 관리자가 설정합니다</p>
            </section>
          )}

          {/* 발송 정책 — 관리자만 */}
          {isAdmin && (
            <section className="rounded-2xl border border-neutral-200 bg-white p-5 lg:col-span-2">
              <div className="mb-4 flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-100 text-neutral-500"><Clock className="h-[18px] w-[18px]" /></div>
                <div>
                  <h2 className="text-sm font-semibold text-neutral-900">발송 정책</h2>
                  <p className="text-[11px] text-neutral-400">발송 시간대 · 휴일 · 피로도 보호</p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className={labelCls}>발송 시작시간</label>
                  <select value={settings.send_start_hour} onChange={(e) => setSettings({ ...settings, send_start_hour: Number(e.target.value) })} className={inputCls}>
                    {Array.from({ length: 24 }, (_, i) => (<option key={i} value={i}>{i}시</option>))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>발송 종료시간</label>
                  <select value={settings.send_end_hour} onChange={(e) => setSettings({ ...settings, send_end_hour: Number(e.target.value) })} className={inputCls}>
                    {Array.from({ length: 24 }, (_, i) => (<option key={i} value={i}>{i}시</option>))}
                  </select>
                </div>
                {/* ★ 2026-07-11 거짓 설정 정리: "고객당 일일 한도"·"중복 방지 기간" 입력 제거 —
                    발송 경로 소비처 0곳(저장만 되던 죽은 설정). 실제 발송 횟수 제한 = 아래 발송 피로도 보호. */}
              </div>
              <p className="mt-2 text-[12px] text-neutral-500">고객별 발송 횟수 제한은 아래 "발송 피로도 보호"가 담당합니다.</p>
              <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-2">
                <input type="checkbox" checked={settings.holiday_send_allowed} onChange={(e) => setSettings({ ...settings, holiday_send_allowed: e.target.checked })} className="h-4 w-4 rounded accent-indigo-600" />
                <span className="text-sm text-neutral-700">휴일 발송 허용</span>
              </label>

              {/* ★ 2026-07-05 발송 피로도 보호 — opt-in. 끄면(미설정) 제한 없음(현행 그대로) */}
              <div className="mt-3 rounded-xl border border-neutral-100 bg-neutral-50 p-3">
                <label className="flex w-fit cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={settings.fatigue_cap_days != null && settings.fatigue_cap_max != null}
                    onChange={(e) => setSettings({ ...settings, fatigue_cap_days: e.target.checked ? 7 : null, fatigue_cap_max: e.target.checked ? 3 : null })}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                  <span className="text-sm text-neutral-700">발송 피로도 보호</span>
                </label>
                <p className="mt-1.5 text-[12px] text-neutral-500">
                  최근 N일 안에 광고 메시지(문자·알림톡 합산)를 M건 이상 받은 고객을 모든 자동·타겟 발송에서 자동 제외합니다.
                  정보성 메시지와 직접 입력한 수신자는 제한하지 않습니다.
                </p>
                {settings.fatigue_cap_days != null && settings.fatigue_cap_max != null && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {[{ label: '주 1건', days: 7, max: 1 }, { label: '주 2건', days: 7, max: 2 }, { label: '주 3건', days: 7, max: 3 }].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => setSettings({ ...settings, fatigue_cap_days: p.days, fatigue_cap_max: p.max })}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${settings.fatigue_cap_days === p.days && settings.fatigue_cap_max === p.max ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100'}`}
                      >
                        {p.label}
                      </button>
                    ))}
                    <span className="ml-1 text-xs text-neutral-500">직접 설정: 최근</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={settings.fatigue_cap_days}
                      onChange={(e) => setSettings({ ...settings, fatigue_cap_days: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })}
                      className="w-16 rounded-lg border border-neutral-200 px-2 py-1.5 text-center text-xs"
                    />
                    <span className="text-xs text-neutral-500">일 동안</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={settings.fatigue_cap_max}
                      onChange={(e) => setSettings({ ...settings, fatigue_cap_max: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })}
                      className="w-16 rounded-lg border border-neutral-200 px-2 py-1.5 text-center text-xs"
                    />
                    <span className="text-xs text-neutral-500">건까지 허용</span>
                  </div>
                )}
              </div>

              {/* ★ 2026-11-06 C110 효과 측정 대조군 · 겹치는 광고 우선순위 — 회사가 켤 때만(기본 꺼짐) · ★ C113 D1 요금제를 쓰는 회사만 */}
              {settings.ad_gate_ready && settings.ad_gate_allowed && (
                <>
                  <div className="mt-3 rounded-xl border border-neutral-100 bg-neutral-50 p-3">
                    <div className="text-sm font-medium text-neutral-800">효과 측정 대조군</div>
                    <p className="mt-1 text-[12px] text-neutral-500 break-keep">일부 고객에게 일부러 광고를 보내지 않고, 받은 고객과 구매를 비교해 「늘어난 매출」을 성과 리포트에 보여 드립니다. 정보성 메시지에는 걸지 않습니다.</p>
                    <label className="mt-2 flex w-fit cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={settings.global_holdout_pct != null}
                        onChange={(e) => setSettings({ ...settings, global_holdout_pct: e.target.checked ? 5 : null })}
                        className="h-4 w-4 rounded accent-indigo-600" />
                      <span className="text-sm text-neutral-700">전체 대조군</span>
                    </label>
                    {settings.global_holdout_pct != null && (
                      <div className="mt-1.5 ml-6 flex flex-wrap items-center gap-2">
                        {[1, 3, 5, 10].map((v) => (
                          <button key={v} type="button" onClick={() => setSettings({ ...settings, global_holdout_pct: v })}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${settings.global_holdout_pct === v ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100'}`}>{v}%</button>
                        ))}
                        <span className="text-[12px] text-neutral-500 break-keep">고객의 {settings.global_holdout_pct}%는 문자와 카카오 광고를 받지 않습니다(이메일과 앱 푸시는 해당 없음). 비율을 바꾸면 새 비교 기간이 시작됩니다.{settings.global_holdout_since ? ` 지금 기간 시작일은 ${String(settings.global_holdout_since).slice(0, 10)}입니다.` : ''}</span>
                      </div>
                    )}
                    <label className="mt-2 flex w-fit cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={settings.campaign_holdout_pct != null}
                        onChange={(e) => setSettings({ ...settings, campaign_holdout_pct: e.target.checked ? 10 : null })}
                        className="h-4 w-4 rounded accent-indigo-600" />
                      <span className="text-sm text-neutral-700">발송별 대조군</span>
                    </label>
                    {settings.campaign_holdout_pct != null && (
                      <div className="mt-1.5 ml-6 flex flex-wrap items-center gap-2">
                        {[5, 10, 20].map((v) => (
                          <button key={v} type="button" onClick={() => setSettings({ ...settings, campaign_holdout_pct: v })}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${settings.campaign_holdout_pct === v ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100'}`}>{v}%</button>
                        ))}
                        <input type="number" min={1} max={30} value={settings.campaign_holdout_pct}
                          onChange={(e) => setSettings({ ...settings, campaign_holdout_pct: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })}
                          className="w-16 rounded-lg border border-neutral-200 px-2 py-1.5 text-center text-xs" aria-label="발송별 대조군 비율" />
                        <span className="text-[12px] text-neutral-500 break-keep">문자와 카카오 광고 발송마다 대상의 {settings.campaign_holdout_pct}%는 보내지 않고 비교해요. 대조군이 30명 넘게 나오는 발송에만 겁니다.</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 rounded-xl border border-neutral-100 bg-neutral-50 p-3">
                    <label className="flex w-fit cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={settings.send_priority_order != null}
                        onChange={(e) => setSettings({ ...settings, send_priority_order: e.target.checked ? [...AD_BRANCHES] : null })}
                        className="h-4 w-4 rounded accent-indigo-600" />
                      <span className="text-sm text-neutral-700">겹치는 광고 우선순위</span>
                    </label>
                    <p className="mt-1.5 text-[12px] text-neutral-500 break-keep">같은 날 더 높은 갈래 광고가 먼저 잡힌 고객은 낮은 갈래 광고에서 뺍니다. 낮은 갈래가 먼저 잡혔거나 앞 발송의 확정이 크게 늦어지면 둘 다 나갈 수 있어요(하루 횟수는 피로도 상한으로).</p>
                    {settings.send_priority_order && (
                      <ol className="mt-2 grid gap-1.5 sm:max-w-sm">
                        {settings.send_priority_order.map((b, i, arr) => (
                          <li key={b} className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-sm">
                            <span className="w-5 text-xs font-semibold text-indigo-600 tabular-nums">{i + 1}</span>
                            <span className="flex-1 text-neutral-700">{AD_BRANCH_LABEL[b]}</span>
                            <button type="button" aria-label={`${AD_BRANCH_LABEL[b]} 위로`} disabled={i === 0}
                              onClick={() => { const n = [...arr]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setSettings({ ...settings, send_priority_order: n }); }}
                              className="rounded-md border border-neutral-200 px-2 py-0.5 text-xs text-neutral-600 hover:bg-neutral-100 disabled:opacity-30">위</button>
                            <button type="button" aria-label={`${AD_BRANCH_LABEL[b]} 아래로`} disabled={i === arr.length - 1}
                              onClick={() => { const n = [...arr]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setSettings({ ...settings, send_priority_order: n }); }}
                              className="rounded-md border border-neutral-200 px-2 py-0.5 text-xs text-neutral-600 hover:bg-neutral-100 disabled:opacity-30">아래</button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </>
              )}

              {/* ★ 2026-08-04 여정 진행 중 고객 제외(자동마케팅) — opt-in. 끄면(기본) 현행 그대로 겹침 허용 */}
              <div className="mt-3 rounded-xl border border-neutral-100 bg-neutral-50 p-3">
                <label className="flex w-fit cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={settings.automarketing_exclude_journey === true}
                    onChange={(e) => setSettings({ ...settings, automarketing_exclude_journey: e.target.checked })}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                  <span className="text-sm text-neutral-700">여정 진행 중인 고객은 자동마케팅에서 제외</span>
                </label>
                <p className="mt-1.5 text-[12px] text-neutral-500">
                  켜면 고객 여정이 진행 중인 고객(환영·장바구니 안내 등 대화가 이어지는 중)에게는 자동마케팅 문자가 나가지 않습니다.
                  여정이 끝나면 다시 자동마케팅 대상에 포함됩니다. 끄면 지금처럼 둘 다 발송됩니다.
                </p>
              </div>
            </section>
          )}

        </div>
      </main>

      {/* ★ 2026-10-02 담당자 변경 — 새 담당자 본인인증을 거쳐야 바뀐다 */}
      {showIdentityChange && (
        <IdentityVerifyModal
          mode={{ kind: 'change' }}
          onChanged={async (info) => {
            setShowIdentityChange(false);
            await loadIdentityInfo();
            showToast('success', `담당자가 ${info.name}님(${info.maskedPhone})으로 등록되었습니다.`);
          }}
          onClose={() => setShowIdentityChange(false)}
        />
      )}

      {/* 토스트 */}
      {toast.show && (
        <div className={`fixed left-1/2 top-5 z-[100] flex -translate-x-1/2 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-white shadow-lg ${toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'}`}>
          {toast.type === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          {toast.message}
        </div>
      )}
    </div>
  );
}
