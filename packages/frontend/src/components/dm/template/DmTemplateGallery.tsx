import { useEffect, useMemo, useRef, useState } from 'react';
import { Gift, LayoutGrid, Sparkles, RefreshCw } from 'lucide-react';
import ZoneSegmented from '../../zone/ZoneSegmented';
import ZoneSelect from '../../zone/ZoneSelect';
import type { TplCard, TplChannel, TplGallery } from '../tpl-api';
import TemplateFrame from './TemplateFrame';
import DmTemplateWizard, { type BuiltNotice } from './DmTemplateWizard';
import HubModal from '../../make/hub/HubModal';
import { TPL_TAB_LABEL } from '../../make/hub/HubCards';

type Tab = TplCard['branch'];
const TAB_ICON = { A: Sparkles, B: LayoutGrid, C: Gift } as const;
const NARROW = '(max-width: 760px)';

/**
 * ★ 1206 §26-4 0-1 템플릿 갤러리 — 탭 셋 · 거름 = 업종(회사 업종 기본) · 연령 태그 ·
 * 카드 = 서버가 그린 시안(만들기와 같은 조립 · 예시 브랜드로 채움) · [이 템플릿으로 만들기] → 마법사.
 * ★ 1208 C180 인라인 절 → 큰 창(설계서 §2-3) · 왼 카드 격자 + 오른 큰 미리보기(DM 휴대폰 · 메일 창) · 「완성 이미지로」 탭 삭제
 * (카탈로그 길 = 입구 카탈로그 카드 · 「그 밖에」 완성 이미지로) · 갤러리 자료 = 화면이 한 번 불러와 입구 부채와 같이 씀.
 */
export default function DmTemplateGallery({ open, onClose, channel = 'dm', gallery, initialKey, onBuilt }: {
  open: boolean; onClose: () => void; channel?: TplChannel;
  gallery: { g: TplGallery | null; failed: boolean; reload: () => void };
  /** 부채에서 열면 앞 판(그 갈래 탭 · 그 판을 골라 둔 채) */
  initialKey: string | null;
  onBuilt: (id: string, notice: BuiltNotice) => void;
}) {
  const { g, failed, reload } = gallery;
  const [tab, setTab] = useState<Tab>('A');
  const [industry, setIndustry] = useState('all');
  const [age, setAge] = useState('all');
  const [pickKey, setPickKey] = useState<string | null>(null);
  const [wizard, setWizard] = useState<TplCard | null>(null);
  const inited = useRef(false);

  // 열 때 한 번: 업종 = 회사 업종(지금 그대로) · 부채 앞 판이면 그 갈래 · 그 판(업종이 거름과 다르면 모든 업종)
  useEffect(() => {
    if (!open) { inited.current = false; setWizard(null); return; }
    if (inited.current || !g) return;
    inited.current = true;
    const init = g.templates.find((t) => t.key === initialKey) || null;
    const company = String(g.industry || 'all');
    setTab(init?.branch || 'A');
    setIndustry(init && init.branch === 'A' && init.industry !== company ? 'all' : company);
    setAge('all');
    setPickKey(init?.key || null);
  }, [open, g, initialKey]);

  const shown = useMemo(() => (g?.templates || []).filter((t) => t.branch === tab
    && (tab !== 'A' || industry === 'all' || t.industry === industry)
    && (age === 'all' || t.ages.includes(age))), [g, tab, industry, age]);
  // 고른 판 = 거른 목록에서 매번 정한다(갈래 · 업종 · 연령을 바꿔 빠지면 첫 판 · 비면 미리보기 · 만들기 0)
  const cur = shown.find((t) => t.key === pickKey) ?? shown[0] ?? null;
  const ageLabel = (a: string) => g?.ages.find((x) => x.value === a)?.label || a;
  const cardAge = (t: TplCard): 'base' | 'senior' => (age === '50s_plus' || (t.ages.length === 1 && t.ages[0] === '50s_plus') ? 'senior' : 'base');
  const mail = channel === 'email';
  const brand = cur?.example?.brand || '';

  return (
    <HubModal
      open={open}
      onClose={onClose}
      tone={channel}
      title="템플릿으로 시작"
      desc={mail ? '고르고 사진 · 내용 몇 가지만 넣으면 메일이 완성돼요 · 누르면 오른쪽에 받은 메일처럼 보여요' : '고르고 사진 · 내용 몇 가지만 넣으면 완성돼요 · 누르면 오른쪽에 크게 보여요'}
      toolbar={(
        <>
          <ZoneSegmented ariaLabel="템플릿 갈래" items={(['A', 'B', 'C'] as const).map((id) => ({ id, label: TPL_TAB_LABEL[channel][id], icon: TAB_ICON[id] }))} value={tab} onChange={setTab} />
          {g && (
            <div className="mh-r">
              {tab === 'A' && <ZoneSelect ariaLabel="업종" value={industry} onChange={setIndustry} options={[{ value: 'all', label: '모든 업종' }, ...g.industries]} />}
              <ZoneSelect ariaLabel="연령" value={age} onChange={setAge} options={[{ value: 'all', label: '모든 연령' }, ...g.ages]} />
            </div>
          )}
        </>
      )}
      after={wizard && (
        <DmTemplateWizard
          tpl={wizard}
          channel={channel}
          liveEvents={g?.live_events || []}
          initialAge={cardAge(wizard)}
          onClose={() => setWizard(null)}
          onBuilt={(id, notice) => { setWizard(null); onClose(); onBuilt(id, notice); }}
        />
      )}
    >
      <div className={`mh-tbody${cur ? '' : ' mh-solo'}`}>
        <div className="mh-tgrid">
          {failed ? (
            <div className="mh-note">
              템플릿을 불러오지 못했어요.<br />
              <button type="button" className="mh-retry" onClick={reload}><RefreshCw className="w-3.5 h-3.5" />다시 불러오기</button>
            </div>
          ) : !g ? (
            Array.from({ length: 6 }, (_, i) => <div key={i} className="rounded-2xl bg-slate-100 animate-pulse" style={{ aspectRatio: mail ? '1 / 1.5' : '1 / 1.95' }} />)
          ) : shown.length === 0 ? (
            <div className="mh-note">이 조건에 맞는 템플릿이 없어요. 업종 · 연령을 넓혀 보세요.</div>
          ) : shown.map((t, i) => {
            const on = cur?.key === t.key;
            return (
              <button key={t.key} type="button" className={`mh-tc${on ? ' on' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 60}ms` }} aria-pressed={on}
                onClick={() => { if (window.matchMedia?.(NARROW).matches) setWizard(t); else setPickKey(t.key); }}>
                <div className="mh-fr"><TemplateFrame tplKey={t.key} age={cardAge(t)} channel={channel} ratio={mail ? 1.18 : 1.6} /></div>
                <div className="mh-in">
                  <div className="mh-t1"><b>{t.name}</b>{mail && t.example && <span className="mh-br">{t.example.brand} 예시</span>}</div>
                  <div className="mh-sm mh-keep">{t.summary}</div>
                  <div className="mh-cr">
                    {t.ages.length < 3 && t.ages.map((a) => <em key={a}>{ageLabel(a)}</em>)}
                    <strong>{t.quote.total}크레딧</strong>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        {cur && (
          <aside className="mh-pv" aria-label={`${cur.name} 미리보기`}>
            {mail ? (
              <div className="mh-bigm">
                <div className="mh-mh2"><span className="mh-av">{(brand || cur.name).slice(0, 1)}</span><div className="mh-w"><b>{brand || cur.name}</b><span>받는 사람 · 고객님</span></div></div>
                <div className="mh-subj">{cur.example?.subject || cur.name}</div>
                <div className="mh-scr"><TemplateFrame fill tplKey={cur.key} age={cardAge(cur)} channel="email" /></div>
              </div>
            ) : (
              <div className="mh-bigph"><div className="mh-scr"><TemplateFrame fill tplKey={cur.key} age={cardAge(cur)} channel="dm" /></div></div>
            )}
            <div className="mh-meta"><b>{cur.name}</b><span>{cur.summary}</span></div>
            <button type="button" className="mh-cta" onClick={() => setWizard(cur)}>이 템플릿으로 만들기 · {cur.quote.total}크레딧</button>
            <div className="mh-hint mh-keep">예시 브랜드예요 · 만들 때 우리 회사 사진과 글로 바뀌어요</div>
          </aside>
        )}
      </div>
    </HubModal>
  );
}
