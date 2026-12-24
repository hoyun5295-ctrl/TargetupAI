/**
 * BrandBasicInfoTab — 브랜드 학습 ①기본정보 탭 (2026-07-21 통합).
 *
 * ★ 2026-12-16 C190(설계서 docs/2026-12-16-brand-basic-info-per-user-design.md §5-5) — 읽기 · 저장 = 브랜드 범위 주소(/v2) 하나:
 *   읽기 = GET /api/dm/brand-basic-info/v2(범위 값 · 바꿀 수 있는 칸 editable · 사업자 출처 legal_source · 범위 scope) + GET /api/dm/brand-kit/v2(연락처 · SNS)
 *   저장 = PUT /api/dm/brand-basic-info/v2 한 번 · 몸 { changes } = 불러온 값에서 바꾼 칸 · 키만(바꿀 수 있는 칸 안) · 못 바꾼 칸 = 답 skipped 알림
 *   바꿀 수 없는 칸(사업자 칸) = 잠금 · 그 묶음 아래 출처 한 줄. 일반 사용자 = 자기 브랜드(비운 칸 = 회사 기본값) · 관리자 = 회사 기본값.
 * 심플·모던·시인성: 섹션 그룹 + 라벨 + 있는 것만 채우는 선택 입력. native dialog 0 (useToast).
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2, Building2, Phone, Share2 } from 'lucide-react';
import { brandInfoSaved } from '../../utils/brand-info-gate';
import { BRAND_BASIC_INFO_URL, brandFailText, pickChanged, skippedNotice, type BrandSkip } from '../../utils/brand-form';
import { COMPANY_PHONE } from '../../constants/company';

type BasicInfo = {
  brand_name?: string; company_name?: string; business_number?: string;
  ceo_name?: string; address?: string; // ★ 2026-12-24 C207 대표자 · 사업장 주소 = DM · 메일 꼬리 꼭 칸
  business_type?: string; business_category?: string; industry_code?: string; // 업태=business_type, 종목=business_category
};
type Contact = { phone?: string; cs_phone?: string; cs_hours?: string; email?: string; website?: string; address?: string; mail_order_no?: string };
type Sns = { instagram?: string; youtube?: string; kakao?: string; naver?: string; facebook?: string };

interface Props { apiBase: string; token: string; onToast: (msg: string, type?: 'success' | 'error' | 'info') => void; /** ★ 2026-12-24 C207 저장된 뒤(막힌 자리에서 연 창이 닫힌다) */ onSaved?: () => void; }

const IN = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-300 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed';
const LB = 'text-[11px] font-semibold text-slate-500 mb-1 block';
const BASIC_KEYS: (keyof BasicInfo)[] = ['brand_name', 'company_name', 'business_number', 'business_type', 'business_category', 'industry_code', 'ceo_name', 'address'];
const LEGAL_KEYS: (keyof BasicInfo)[] = ['company_name', 'business_number', 'business_type', 'business_category', 'ceo_name', 'address'];

const LEGAL_NOTE: Record<'companies' | 'account', string> = {
  companies: `회사 사업자 정보예요. 이 계정만 다른 사업자를 쓰려면 고객센터(${COMPANY_PHONE})로 알려 주세요.`,
  account: `정산에 등록된 이 계정의 사업자예요. 바꾸려면 고객센터(${COMPANY_PHONE})로 알려 주세요.`,
};
const SCOPE_NOTE: Record<'user' | 'company', string> = {
  user: '이 계정의 브랜드예요. 비워 둔 칸은 회사 기본값을 써요. 브랜드킷 · 브랜드보이스는 회사 공통이에요.',
  company: '회사 기본값이에요. 계정마다 따로 넣은 값이 있으면 그 계정은 그 값을 써요.',
};

const pickBasic = (b: any): BasicInfo => Object.fromEntries(BASIC_KEYS.map((k) => [k, b?.[k] ?? ''])) as BasicInfo;

export default function BrandBasicInfoTab({ apiBase, token, onToast, onSaved }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [info, setInfo] = useState<BasicInfo>({});
  const [contact, setContact] = useState<Contact>({});
  const [sns, setSns] = useState<Sns>({});
  // 불러온 값(바꾼 칸 고르기 기준) — 저장 답으로 갱신
  const [base, setBase] = useState<{ info: BasicInfo; contact: Contact; sns: Sns }>({ info: {}, contact: {}, sns: {} });
  const [editable, setEditable] = useState<string[]>([]);
  const [legalSource, setLegalSource] = useState<'companies' | 'account'>('companies');
  const [scope, setScope] = useState<'user' | 'company'>('company');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [industries, setIndustries] = useState<Array<{ code: string; label: string }>>([]);
  // ★ brand-kit 조회 성공 여부 — 실패 시 연락처 · SNS 는 보내지 않는다(빈 화면 값으로 덮어쓰기 방지 · Codex High)
  const [kitOk, setKitOk] = useState(false);
  const authHeaders = useRef({ Authorization: `Bearer ${token}` }).current;

  useEffect(() => {
    (async () => {
      const [bRes, kRes, indRes] = await Promise.allSettled([
        fetch(`${apiBase}${BRAND_BASIC_INFO_URL}`, { headers: authHeaders }),
        fetch(`${apiBase}/api/dm/brand-kit/v2`, { headers: authHeaders }),
        fetch(`${apiBase}/api/dm/industry-codes`, { headers: authHeaders }),
      ]);
      try {
        let nextInfo: BasicInfo = {};
        let nextContact: Contact = {};
        let nextSns: Sns = {};
        if (bRes.status === 'fulfilled' && bRes.value.ok) {
          const d = await bRes.value.json();
          nextInfo = pickBasic(d?.basic_info);
          applyRules(d);
        } else {
          const status = bRes.status === 'fulfilled' ? bRes.value.status : 0;
          const body = bRes.status === 'fulfilled' ? await bRes.value.json().catch(() => ({})) : {};
          setLoadError(brandFailText(status, body));
        }
        if (kRes.status === 'fulfilled' && kRes.value.ok) {
          const k = await kRes.value.json();
          nextContact = { ...(k?.brand_kit?.contact || {}) };
          nextSns = { ...(k?.brand_kit?.sns || {}) };
          setKitOk(true);
        }
        setInfo(nextInfo); setContact(nextContact); setSns(nextSns);
        setBase({ info: nextInfo, contact: nextContact, sns: nextSns });
        if (indRes.status === 'fulfilled' && indRes.value.ok) {
          const ind = await indRes.value.json();
          setIndustries(Array.isArray(ind?.industries) ? ind.industries : []);
        }
      } finally { setLoading(false); }
    })();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);

  // ★ 2026-12-16 C190 구현 3R — 바꿀 수 있는 칸 · 사업자 출처 · 범위 = 서버 보기(불러오기 · 저장 답 같은 함수 · 저장 뒤 계정 사업자가 생겼으면 그 칸도 바로 잠김)
  function applyRules(d: any) {
    setEditable(Array.isArray(d?.editable) ? d.editable : []);
    setLegalSource(d?.legal_source === 'account' ? 'account' : 'companies');
    setScope(d?.scope === 'user' ? 'user' : 'company');
  }
  const can = (key: string) => editable.includes(key);
  /** 연락처 칸 — 통신판매업 신고번호만 관리자 칸(서버 칸 이름 = mail_order_no) */
  const canContact = (k: string) => can(k === 'mail_order_no' ? k : `contact.${k}`);

  const save = async () => {
    const changes: Record<string, unknown> = pickChanged(base.info, info, can);
    if (kitOk) {
      const c = pickChanged(base.contact, contact, canContact);
      const s = pickChanged(base.sns, sns, (k) => can(`sns.${k}`));
      if (Object.keys(c).length) changes.contact = c;
      if (Object.keys(s).length) changes.sns = s;
    }
    if (!Object.keys(changes).length) { onToast('바뀐 칸이 없어요.', 'info'); return; }
    setSaving(true);
    try {
      const r = await fetch(`${apiBase}${BRAND_BASIC_INFO_URL}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeaders }, body: JSON.stringify({ changes }),
      });
      const d = await r.json().catch(() => ({}));
      // 서버 거절 사유(사업자등록번호 형식 · 준비 전 503 등)를 그대로 보여 준다
      if (!r.ok) { onToast(brandFailText(r.status, d), 'error'); return; }
      const nextInfo = pickBasic(d?.basic_info);
      applyRules(d);
      const nextContact: Contact = kitOk ? { ...(d?.contact || {}) } : contact;
      const nextSns: Sns = kitOk ? { ...(d?.sns || {}) } : sns;
      setInfo(nextInfo); setContact(nextContact); setSns(nextSns);
      setBase({ info: nextInfo, contact: nextContact, sns: nextSns });
      const notice = skippedNotice(d?.skipped as BrandSkip[] | undefined);
      if (notice) onToast(notice, 'info');
      else if (!kitOk) onToast('기본정보는 저장됐어요. (연락처·SNS는 불러오지 못해 이번엔 건너뜀. 다시 열어 저장해주세요)', 'info');
      else onToast('기본정보가 저장됐어요. DM·이메일·인앱 생성이 이 정보를 참고합니다.', 'success');
      brandInfoSaved();
      if (!notice && kitOk) onSaved?.();
    } catch {
      onToast('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'error');
    } finally { setSaving(false); }
  };

  if (loading) return <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 text-sky-700 animate-spin" /></div>;

  const legalLocked = LEGAL_KEYS.some((k) => !can(k));

  // ★ 2026-12-16 C190 구현 1R #7 — 저장 중에는 칸을 잠근다(답이 화면을 서버 값으로 바꿀 때 그사이 친 글자가 사라지지 않게)
  return (
    <fieldset disabled={saving} className="min-w-0 space-y-5">
      {loadError
        ? <p className="px-1 text-xs text-rose-600 break-keep">{loadError}</p>
        : <p className="px-1 text-xs text-slate-500 break-keep">{SCOPE_NOTE[scope]}</p>}

      {/* 회사·사업자 */}
      <section className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600"><Building2 className="w-4 h-4 text-sky-700" /> 회사·사업자 정보</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div><label className={LB}>브랜드명</label><input className={IN} disabled={!can('brand_name')} value={info.brand_name || ''} onChange={(e) => setInfo((s) => ({ ...s, brand_name: e.target.value }))} placeholder="예: 한줄로" /></div>
          <div><label className={LB}>상호(법인명)</label><input className={IN} disabled={!can('company_name')} value={info.company_name || ''} onChange={(e) => setInfo((s) => ({ ...s, company_name: e.target.value }))} placeholder="예: 주식회사 인비토" /></div>
          <div><label className={LB}>대표자</label><input className={IN} disabled={!can('ceo_name')} value={info.ceo_name || ''} onChange={(e) => setInfo((s) => ({ ...s, ceo_name: e.target.value }))} placeholder="예: 홍길동" /></div>
          <div><label className={LB}>사업자등록번호</label><input className={IN} disabled={!can('business_number')} value={info.business_number || ''} onChange={(e) => setInfo((s) => ({ ...s, business_number: e.target.value }))} placeholder="000-00-00000" /></div>
          <div>
            <label className={LB}>업종 (문안·템플릿 추천 참조)</label>
            <select className={IN + ' [&>option]:bg-slate-800'} disabled={!can('industry_code')} value={info.industry_code || ''} onChange={(e) => setInfo((s) => ({ ...s, industry_code: e.target.value }))}>
              <option value="">선택 안 함</option>
              {industries.map((i) => <option key={i.code} value={i.code}>{i.label}</option>)}
            </select>
          </div>
          <div><label className={LB}>업태</label><input className={IN} disabled={!can('business_type')} value={info.business_type || ''} onChange={(e) => setInfo((s) => ({ ...s, business_type: e.target.value }))} placeholder="예: 도소매" /></div>
          <div><label className={LB}>종목</label><input className={IN} disabled={!can('business_category')} value={info.business_category || ''} onChange={(e) => setInfo((s) => ({ ...s, business_category: e.target.value }))} placeholder="예: 화장품" /></div>
          <div><label className={LB}>통신판매업 신고번호</label><input className={IN} disabled={!canContact('mail_order_no')} value={contact.mail_order_no || ''} onChange={(e) => setContact((s) => ({ ...s, mail_order_no: e.target.value }))} placeholder="예: 제2026-서울송파-0000호" /></div>
          <div className="md:col-span-2"><label className={LB}>사업장 주소</label><input className={IN} disabled={!can('address')} value={info.address || ''} onChange={(e) => setInfo((s) => ({ ...s, address: e.target.value }))} placeholder="사업자등록증에 적힌 주소" /></div>
        </div>
        <p className="text-[11px] text-slate-500 break-keep">상호, 대표자, 사업자등록번호, 사업장 주소와 고객센터 번호는 템플릿 DM · 메일 꼬리에 꼭 들어가야 보낼 수 있어요.</p>
        {!loadError && legalLocked && <p className="text-[11px] text-slate-500 break-keep">{LEGAL_NOTE[legalSource]}</p>}
      </section>

      {/* 연락처 */}
      <section className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600"><Phone className="w-4 h-4 text-sky-700" /> 고객 연락처 · 매장 (DM·이메일에 자동으로 들어가요)</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div><label className={LB}>대표전화</label><input className={IN} disabled={!can('contact.phone')} value={contact.phone || ''} onChange={(e) => setContact((s) => ({ ...s, phone: e.target.value }))} placeholder="02-000-0000" /></div>
          <div><label className={LB}>고객센터 번호</label><input className={IN} disabled={!can('contact.cs_phone')} value={contact.cs_phone || ''} onChange={(e) => setContact((s) => ({ ...s, cs_phone: e.target.value }))} placeholder="1544-0000" /></div>
          <div><label className={LB}>고객센터 운영 시간</label><input className={IN} disabled={!can('contact.cs_hours')} value={contact.cs_hours || ''} onChange={(e) => setContact((s) => ({ ...s, cs_hours: e.target.value }))} placeholder="예: 평일 10:00 ~ 18:00" /></div>
          <div><label className={LB}>이메일</label><input className={IN} disabled={!can('contact.email')} value={contact.email || ''} onChange={(e) => setContact((s) => ({ ...s, email: e.target.value }))} placeholder="cs@brand.co.kr" /></div>
          <div><label className={LB}>홈페이지</label><input className={IN} disabled={!can('contact.website')} value={contact.website || ''} onChange={(e) => setContact((s) => ({ ...s, website: e.target.value }))} placeholder="https://www.brand.co.kr" /></div>
          <div className="md:col-span-2"><label className={LB}>매장 주소{legalSource === 'companies' ? ' (사업장 주소가 비어 있으면 꼬리에도 들어가요)' : ''}</label><input className={IN} disabled={!can('contact.address')} value={contact.address || ''} onChange={(e) => setContact((s) => ({ ...s, address: e.target.value }))} placeholder="서울시 ..." /></div>
        </div>
      </section>

      {/* 공식 SNS */}
      <section className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600"><Share2 className="w-4 h-4 text-sky-700" /> 공식 SNS <span className="text-slate-400 font-normal">· 있는 것만</span></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div><label className={LB}>인스타그램</label><input className={IN} disabled={!can('sns.instagram')} value={sns.instagram || ''} onChange={(e) => setSns((s) => ({ ...s, instagram: e.target.value }))} placeholder="https://instagram.com/..." /></div>
          <div><label className={LB}>유튜브</label><input className={IN} disabled={!can('sns.youtube')} value={sns.youtube || ''} onChange={(e) => setSns((s) => ({ ...s, youtube: e.target.value }))} placeholder="https://youtube.com/@..." /></div>
          <div><label className={LB}>카카오톡 채널</label><input className={IN} disabled={!can('sns.kakao')} value={sns.kakao || ''} onChange={(e) => setSns((s) => ({ ...s, kakao: e.target.value }))} placeholder="https://pf.kakao.com/..." /></div>
          <div><label className={LB}>네이버</label><input className={IN} disabled={!can('sns.naver')} value={sns.naver || ''} onChange={(e) => setSns((s) => ({ ...s, naver: e.target.value }))} placeholder="https://blog.naver.com/..." /></div>
          <div><label className={LB}>페이스북</label><input className={IN} disabled={!can('sns.facebook')} value={sns.facebook || ''} onChange={(e) => setSns((s) => ({ ...s, facebook: e.target.value }))} placeholder="https://facebook.com/..." /></div>
        </div>
      </section>

      <div className="flex justify-end">
        <button onClick={save} disabled={saving || !!loadError} className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl shadow-lg shadow-sky-500/25 transition-all disabled:opacity-40 flex items-center gap-2">
          {saving && <Loader2 className="w-4 h-4 animate-spin" />} 기본정보 저장
        </button>
      </div>
    </fieldset>
  );
}
