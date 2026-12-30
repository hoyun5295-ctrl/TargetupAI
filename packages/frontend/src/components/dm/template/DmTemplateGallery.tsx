import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import ZoneSelect from '../../zone/ZoneSelect';
import { tplCost, type TplCard, type TplChannel, type TplGallery } from '../tpl-api';
import TemplateFrame from './TemplateFrame';
import DmTemplateWizard, { type BuiltNotice } from './DmTemplateWizard';
import HubModal from '../../make/hub/HubModal';

const NARROW = '(max-width: 760px)';
/** 회사 업종 → 앞에 둘 묶음 */
const PACK_OF: Record<string, string> = { food: 'cafe', beauty: 'beauty', fashion: 'fashion' };

/**
 * ★ 1206 §26-4 0-1 템플릿 갤러리 · ★ 1208 C180 큰 창(왼 카드 격자 + 오른 큰 미리보기)
 * ★ 1230 C220 탭 셋 → 묶음 칩(전체 · 뷰티 · 패션 · 카페 · 병원 · 행사 · 상품 여러 개 · 서버 표) · 카드 = 첫 장면이 다 보이는 세로 그림 +
 *   「이럴 때」 + 필요한 재료 + 크레딧 · 큰 DM 미리보기는 실제로 누르고 넘겨 볼 수 있다. 처음 = 전체(우리 업종 묶음이 앞).
 */
export default function DmTemplateGallery({ open, onClose, channel = 'dm', gallery, initialKey, onBuilt }: {
  open: boolean; onClose: () => void; channel?: TplChannel;
  gallery: { g: TplGallery | null; failed: boolean; reload: () => void };
  /** 부채에서 열면 앞 판(그 판을 골라 둔 채) */
  initialKey: string | null;
  onBuilt: (id: string, notice: BuiltNotice) => void;
}) {
  const { g, failed, reload } = gallery;
  const [pack, setPack] = useState('all');
  const [age, setAge] = useState('all');
  const [pickKey, setPickKey] = useState<string | null>(null);
  const [wizard, setWizard] = useState<TplCard | null>(null);
  const inited = useRef(false);

  useEffect(() => {
    if (!open) { inited.current = false; setWizard(null); return; }
    if (inited.current || !g) return;
    inited.current = true;
    setPack('all');
    setAge('all');
    setPickKey(g.templates.find((t) => t.key === initialKey)?.key || null);
  }, [open, g, initialKey]);

  const packs = useMemo(() => (g?.packs || []).filter((p) => g?.templates.some((t) => t.pack === p.value)), [g]);
  const shown = useMemo(() => {
    const mine = PACK_OF[String(g?.industry || '')] || '';
    const list = (g?.templates || []).filter((t) => (pack === 'all' || t.pack === pack) && (age === 'all' || t.ages.includes(age)));
    // 첫 장면이 앞(그 안에서 우리 업종 먼저) · 상품 표와 룰렛은 뒤
    const rank = (t: TplCard) => (t.look ? (pack === 'all' && t.pack === mine ? 0 : 1) : 2);
    return list.slice().sort((a, b) => rank(a) - rank(b));
  }, [g, pack, age]);
  // 고른 판 = 거른 목록에서 매번 정한다(묶음 · 연령을 바꿔 빠지면 첫 판 · 비면 미리보기 · 만들기 0)
  const cur = shown.find((t) => t.key === pickKey) ?? shown[0] ?? null;
  const cardAge = (t: TplCard): 'base' | 'senior' => (age === '50s_plus' || (t.ages.length === 1 && t.ages[0] === '50s_plus') ? 'senior' : 'base');
  const mail = channel === 'email';
  const brand = cur?.example?.brand || '';

  return (
    <HubModal
      open={open}
      onClose={onClose}
      tone={channel}
      title="템플릿으로 시작"
      desc="마음에 드는 장면을 고르면 우리 상품 사진과 글로 바꿔 드려요"
      toolbar={g && (
        <>
          <div className="mh-packs" role="group" aria-label="템플릿 묶음">
            {[{ value: 'all', label: '전체' }, ...packs].map((p) => (
              <button key={p.value} type="button" aria-pressed={pack === p.value} className={pack === p.value ? 'on' : ''} onClick={() => setPack(p.value)}>{p.label}</button>
            ))}
          </div>
          <div className="mh-r">
            <ZoneSelect ariaLabel="연령" value={age} onChange={setAge} options={[{ value: 'all', label: '모든 연령' }, ...g.ages]} />
          </div>
        </>
      )}
      after={wizard && g && (
        <DmTemplateWizard
          tpl={wizard}
          channel={channel}
          gallery={g}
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
            Array.from({ length: 6 }, (_, i) => <div key={i} className="rounded-2xl bg-slate-100 animate-pulse" style={{ aspectRatio: mail ? '1 / 1.5' : '1 / 2.4' }} />)
          ) : shown.length === 0 ? (
            <div className="mh-note">이 조건에 맞는 템플릿이 없어요. 묶음이나 연령을 넓혀 보세요.</div>
          ) : shown.map((t, i) => {
            const on = cur?.key === t.key;
            return (
              <button key={t.key} type="button" className={`mh-tc${mail ? '' : ' mh-full'}${on ? ' on' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }} aria-pressed={on}
                onClick={() => { if (window.matchMedia?.(NARROW).matches) setWizard(t); else setPickKey(t.key); }}>
                <div className="mh-fr"><TemplateFrame tplKey={t.key} age={cardAge(t)} channel={channel} ratio={mail ? 1.18 : 2.05} /></div>
                <div className="mh-in">
                  <div className="mh-t1"><b>{t.name}</b></div>
                  <div className="mh-sm mh-keep">{t.when}</div>
                  <div className="mh-cr"><strong>{tplCost(t)}</strong></div>
                </div>
              </button>
            );
          })}
        </div>
        {cur && (
          <aside className="mh-pv" aria-label={`${cur.name} 미리보기`}>
            {mail ? (
              <div className="mh-bigm">
                <div className="mh-mh2"><span className="mh-av">{(brand || cur.name).slice(0, 1)}</span><div className="mh-w"><b>{brand || cur.name}</b><span>받는 사람 고객님</span></div></div>
                <div className="mh-subj">{cur.example?.subject || cur.name}</div>
                <div className="mh-scr"><TemplateFrame fill tplKey={cur.key} age={cardAge(cur)} channel="email" /></div>
              </div>
            ) : (
              <div className="mh-bigph"><div className="mh-scr"><TemplateFrame fill live tplKey={cur.key} age={cardAge(cur)} channel="dm" /></div></div>
            )}
            <div className="mh-meta mh-col"><b>{cur.name}</b><span className="mh-keep">{cur.need || cur.when}</span></div>
            <button type="button" className="mh-cta" onClick={() => setWizard(cur)}>이 템플릿으로 만들기 {tplCost(cur)}</button>
            <div className="mh-hint mh-keep">{mail ? '' : '위 화면은 직접 눌러 볼 수 있어요. '}보이는 상품과 글은 예시예요. 만들면 우리 회사 것으로 바뀝니다</div>
          </aside>
        )}
      </div>
    </HubModal>
  );
}
