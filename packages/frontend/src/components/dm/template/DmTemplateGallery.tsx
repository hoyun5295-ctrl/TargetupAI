import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Gift, LayoutGrid, Sparkles, Images, RefreshCw } from 'lucide-react';
import ZoneSection from '../../zone/ZoneSection';
import ZoneSegmented from '../../zone/ZoneSegmented';
import ZoneSelect from '../../zone/ZoneSelect';
import { tplApi, TPL_DOORS, type TplCard, type TplChannel, type TplGallery } from '../tpl-api';
import TemplateFrame from './TemplateFrame';
import DmTemplateWizard, { type BuiltNotice } from './DmTemplateWizard';

type Tab = 'A' | 'B' | 'C' | 'IMG';
const TABS: Array<{ id: Tab; label: string; icon: typeof Sparkles }> = [
  { id: 'A', label: '신제품 상세', icon: Sparkles },
  { id: 'B', label: '상품 모음', icon: LayoutGrid },
  { id: 'C', label: '추첨 이벤트', icon: Gift },
  { id: 'IMG', label: '완성 이미지로', icon: Images },
];
/** ★ §26-5 메일 판 탭 셋(신제품 소개 · 상품 모음 · 이벤트 알림 · 완성 이미지 길 = DM 만) */
const MAIL_TABS: typeof TABS = [
  { id: 'A', label: '신제품 소개', icon: Sparkles },
  { id: 'B', label: '상품 모음', icon: LayoutGrid },
  { id: 'C', label: '이벤트 알림', icon: Gift },
];

/**
 * ★ 1206 §26-4 0-1 템플릿 갤러리 — DM 만들기 첫 입구 · 탭 넷 · 거름 = 업종(회사 업종 기본) · 연령 태그 ·
 * 카드 = 서버가 그린 시안(만들기와 같은 조립) · 누르면 휴대폰 틀 미리보기 → [이 템플릿으로] → 마법사.
 * 「완성 이미지로」 = 지금 카탈로그 길 그대로(0-⑧ · 0줄 변화).
 */
export default function DmTemplateGallery({ onBuilt, channel = 'dm' }: { onBuilt: (id: string, notice: BuiltNotice) => void; channel?: TplChannel }) {
  const tabs = channel === 'email' ? MAIL_TABS : TABS;
  const navigate = useNavigate();
  const [g, setG] = useState<TplGallery | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>('A');
  const [industry, setIndustry] = useState('all');
  const [age, setAge] = useState('all');
  const [pick, setPick] = useState<TplCard | null>(null);

  const load = () => {
    setFailed(false);
    tplApi.get(TPL_DOORS[channel].list)
      .then((r) => { setG(r.data as TplGallery); setIndustry(String(r.data?.industry || 'all')); })
      .catch(() => setFailed(true));
  };
  useEffect(load, []);

  const shown = useMemo(() => (g?.templates || []).filter((t) => t.branch === tab
    && (tab !== 'A' || industry === 'all' || t.industry === industry)
    && (age === 'all' || t.ages.includes(age))), [g, tab, industry, age]);
  const ageLabel = (a: string) => g?.ages.find((x) => x.value === a)?.label || a;
  const cardAge = (t: TplCard): 'base' | 'senior' => (age === '50s_plus' || (t.ages.length === 1 && t.ages[0] === '50s_plus') ? 'senior' : 'base');

  return (
    <section className="pt-5" aria-label="템플릿으로 만들기">
      <ZoneSection
        title="템플릿으로 만들기"
        desc={channel === 'email' ? '고르고 상품 · 내용 몇 가지만 넣으면 메일 초안이 완성돼요' : '고르고 사진 · 내용 몇 가지만 넣으면 완성돼요'}
        filter={<ZoneSegmented ariaLabel="템플릿 갈래" items={tabs.map((x) => ({ id: x.id, label: x.label, icon: x.icon }))} value={tab} onChange={setTab} />}
        right={g && tab !== 'IMG' ? (
          <>
            {tab === 'A' && (
              <ZoneSelect ariaLabel="업종" value={industry} onChange={setIndustry}
                options={[{ value: 'all', label: '모든 업종' }, ...g.industries]} />
            )}
            <ZoneSelect ariaLabel="연령" value={age} onChange={setAge} options={[{ value: 'all', label: '모든 연령' }, ...g.ages]} />
          </>
        ) : undefined}
      />

      {tab === 'IMG' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-sky-400 to-blue-500 flex items-center justify-center shrink-0"><BookOpen className="w-5 h-5 text-white" /></div>
          <div className="flex-1 min-w-0">
            <div className="text-[15px] font-bold text-slate-900">완성된 이미지로 카탈로그 · 브로셔 만들기</div>
            <div className="text-[13px] text-slate-500 mt-0.5">쪽 이미지를 넣으면 넘겨 보는 카탈로그 DM 이 돼요.</div>
          </div>
          <button type="button" onClick={() => navigate('/quick-campaign?channel=catalog')}
            className="h-10 px-5 rounded-xl text-[13.5px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 shrink-0">카탈로그 만들기</button>
        </div>
      ) : failed ? (
        <div className="rounded-2xl border border-dashed border-slate-300 py-10 text-center">
          <div className="text-[13.5px] text-slate-600">템플릿을 불러오지 못했어요.</div>
          <button type="button" onClick={load} className="mt-3 inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12.5px] font-semibold text-slate-700 border border-slate-300 hover:bg-slate-100">
            <RefreshCw className="w-3.5 h-3.5" />다시 불러오기
          </button>
        </div>
      ) : !g ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="rounded-2xl bg-slate-100 animate-pulse" style={{ aspectRatio: '1 / 1.95' }} />)}
        </div>
      ) : shown.length === 0 ? (
        <div className="py-12 text-center text-[13px] text-slate-400">이 조건에 맞는 템플릿이 없어요. 업종 · 연령을 넓혀 보세요.</div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          {shown.map((t) => (
            <button key={t.key} type="button" onClick={() => setPick(t)}
              className="group text-left rounded-2xl border border-slate-200 bg-white overflow-hidden hover:border-indigo-300 hover:shadow-md focus-visible:ring-2 focus-visible:ring-indigo-300 outline-none transition">
              <div className="relative">
                <TemplateFrame tplKey={t.key} age={cardAge(t)} channel={channel} />
                <span className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-white to-transparent pointer-events-none" />
              </div>
              <div className="px-3 pt-2 pb-3">
                <div className="text-[13.5px] font-bold text-slate-900 truncate">{t.name}</div>
                <div className="text-[12px] text-slate-500 mt-0.5 line-clamp-2 min-h-[32px]">{t.summary}</div>
                <div className="flex items-center gap-1 mt-2 flex-wrap">
                  {t.ages.length < 3 && t.ages.map((a) => <span key={a} className="h-5 px-1.5 rounded-md bg-slate-100 text-[10.5px] font-semibold text-slate-600 inline-flex items-center">{ageLabel(a)}</span>)}
                  <span className="ml-auto text-[11.5px] font-bold text-indigo-600 tabular-nums">{t.quote.total}크레딧</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {pick && (
        <DmTemplateWizard
          tpl={pick}
          channel={channel}
          liveEvents={g?.live_events || []}
          initialAge={cardAge(pick)}
          onClose={() => setPick(null)}
          onBuilt={(id, notice) => { setPick(null); onBuilt(id, notice); }}
        />
      )}
    </section>
  );
}
