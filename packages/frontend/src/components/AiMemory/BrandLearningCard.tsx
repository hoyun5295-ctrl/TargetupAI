/**
 * BrandLearningCard — AI 메모리의 "브랜드 학습" 단일 진입점 (2026-07-21 통합).
 * 클릭 → BrandLearningModal(3탭) 오픈. 기존 BrandStudioCard·BrandVoiceCard 2개 카드를 대체.
 */
import { useEffect, useRef, useState } from 'react';
import { Sparkles, Check, Palette } from 'lucide-react';
import BrandLearningModal from './BrandLearningModal';
import { BRAND_BASIC_INFO_URL } from '../../utils/brand-form';

type Toast = (msg: string, type?: 'success' | 'error' | 'info') => void;
type ConfirmOpts = { title: string; description: string; confirmLabel?: string; cancelLabel?: string; onConfirm: () => void };

interface Props { apiBase: string; token: string; onToast: Toast; onConfirm: (opts: ConfirmOpts) => void; /** ★ 2026-10-28 K13-2 바로 열기 */ openVoice?: boolean }

export default function BrandLearningCard({ apiBase, token, onToast, onConfirm, openVoice = false }: Props) {
  const [open, setOpen] = useState(openVoice);
  const [summary, setSummary] = useState<{ color?: string; logo?: boolean; name?: string; voice?: boolean } | null>(null);
  const authHeaders = useRef({ Authorization: `Bearer ${token}` }).current;

  const loadSummary = async () => {
    try {
      const [k, b, v] = await Promise.all([
        // ★ 2026-12-16 C190 요약 칩 = 이 계정 범위 값(/v2 · 브랜드명 = 계정 값 · 없으면 회사 기본값)
        fetch(`${apiBase}/api/dm/brand-kit/v2`, { headers: authHeaders }).then((r) => r.json()).catch(() => ({})),
        fetch(`${apiBase}${BRAND_BASIC_INFO_URL}`, { headers: authHeaders }).then((r) => r.json()).catch(() => ({})),
        fetch(`${apiBase}/api/ai-memory/brand-voice`, { headers: authHeaders }).then((r) => r.json()).catch(() => ({})),
      ]);
      setSummary({ color: k?.brand_kit?.primary_color, logo: !!k?.brand_kit?.logo_url, name: b?.basic_info?.brand_name, voice: v?.voice_learned === true });
    } catch { /* 요약 실패 = 칩만 비움 */ }
  };
  useEffect(() => { loadSummary(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // ★ Codex Low — primary_color는 GET이 항상 기본값을 채워 판정 불가 → 사용자가 실제 넣은 로고·브랜드명으로만 "학습됨" 판정.
  // ★ 2026-10-28 K13-3 — 회사 목소리(확인된 학습)도 「학습됨」에 든다
  const learned = !!(summary?.logo || summary?.name || summary?.voice);

  return (
    <>
      <div className="p-4 bg-gradient-to-br from-sky-50 via-indigo-50 to-violet-50 border border-sky-200 rounded-2xl">
        <div className="flex flex-wrap items-start gap-3">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center flex-shrink-0 shadow-lg shadow-sky-500/30">
            <Palette className="w-6 h-6 text-white" />
          </div>
          <div className="flex-1 min-w-[220px]">
            <h2 className="text-base font-bold text-slate-900 mb-1">브랜드 학습</h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              기본정보 · 브랜드킷 · 브랜드보이스를 한 곳에 학습해두면 DM · 이메일 · 인앱 메시지와 문안 생성이 전부 이 정보를 참고해서 만들어져요.
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {learned ? (
                <>
                  {summary?.name && <span className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-full px-2 py-0.5">{summary.name}</span>}
                  {summary?.color && <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 bg-white border border-slate-200 rounded-full px-2 py-0.5"><span className="w-3 h-3 rounded-full border border-slate-300" style={{ background: summary.color }} /> 브랜드 색</span>}
                  {summary?.logo && <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 bg-white border border-slate-200 rounded-full px-2 py-0.5"><Check className="w-3 h-3 text-emerald-700" /> 로고</span>}
                  {summary?.voice && <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 bg-white border border-slate-200 rounded-full px-2 py-0.5"><Check className="w-3 h-3 text-emerald-700" /> 회사 목소리</span>}
                </>
              ) : (
                <span className="text-[11px] text-amber-800">아직 학습 전이에요. 3탭에 필요한 정보를 채워주세요.</span>
              )}
            </div>
          </div>
          <button
            onClick={() => setOpen(true)}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl shadow-lg shadow-sky-500/25 transition-all flex items-center gap-2"
          >
            <Sparkles className="w-4 h-4" /> {learned ? '브랜드 학습 수정' : '브랜드 학습하기'}
          </button>
        </div>
      </div>

      <BrandLearningModal
        open={open}
        initialTab={openVoice || (summary && !summary.voice) ? 'voice' : undefined}
        autoStartVoice={openVoice}
        onClose={() => { setOpen(false); loadSummary(); }}
        apiBase={apiBase}
        token={token}
        onToast={onToast}
        onConfirm={onConfirm}
      />
    </>
  );
}
