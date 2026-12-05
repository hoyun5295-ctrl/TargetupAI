/**
 * ★ 2026-12-05 C178 빠른 시작 「카페24 주문 알림 세트」 카드(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-12 · D4)
 *
 * 한 번 누르면 여섯 여정을 꺼진 채로 만든다(서버 POST /api/ai/operator/journeys-cafe24-set · AI 0 · 차감 0).
 * 알림톡 넷 = 카카오 승인 전이라 템플릿이 없다 → [템플릿 등록]이 문안 초안을 채운 등록 창을 연다 · 문자 둘 = 문안 초안(채울 자리를 고치면 켤 수 있다).
 * 잠금 = 카페24 미연동(서버 트리거 판정과 같은 사유 · 결제 완료 트리거의 잠금 사유를 그대로 보인다).
 */
import { useState } from 'react';
import { Store, Loader2, Check, MessageSquare, Smartphone, Lock } from 'lucide-react';
import AlimtalkTemplateFormV2, { type TemplateFormData } from '../alimtalk/AlimtalkTemplateFormV2';
import type { AlimtalkSenderProfile } from '../alimtalk/AlimtalkChannelPanel';

interface SetResult {
  created: Array<{ key: string; journeyId: string; name: string; channel: 'kakao' | 'lms' }>;
  skipped: string[];
  templateDrafts: Array<{ key: string; name: string; message: string }>;
}

const ITEMS: Array<{ key: string; label: string; channel: 'kakao' | 'lms'; when: string }> = [
  { key: 'signup', label: '가입 확인', channel: 'kakao', when: '회원가입 즉시' },
  { key: 'deposit', label: '입금 안내', channel: 'kakao', when: '무통장 · 가상계좌 주문 즉시' },
  { key: 'paid', label: '주문 · 결제 완료', channel: 'kakao', when: '결제 즉시' },
  { key: 'return_request', label: '교환 절차 안내', channel: 'kakao', when: '반품 신청 즉시' },
  { key: 'refunded', label: '환불 뒤 재구매', channel: 'lms', when: '환불 7일 뒤 · 광고 문자' },
  { key: 'restock_interest', label: '관심 상품 재입고', channel: 'lms', when: '재입고 즉시 · 광고 문자' },
];

const token = () => localStorage.getItem('token') || '';

export default function Cafe24OrderSetCard({ lockedReason, senders, onCreated }: {
  /** 잠금 사유(카페24 미연동) · null = 열림 */
  lockedReason: string | null;
  senders: AlimtalkSenderProfile[];
  onCreated?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SetResult | null>(null);
  const [seed, setSeed] = useState<{ key: string; data: Partial<TemplateFormData> } | null>(null);
  const [categories, setCategories] = useState<Array<{ category_code: string; name: string; group_name?: string | null }>>([]);
  const [done, setDone] = useState<Set<string>>(new Set());

  const create = async () => {
    if (busy || lockedReason) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/operator/journeys-cafe24-set', { method: 'POST', headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) { setError(data?.error || '세트를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.'); return; }
      setResult({ created: data.created || [], skipped: data.skipped || [], templateDrafts: data.templateDrafts || [] });
      onCreated?.();
    } catch {
      setError('세트를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const openTemplate = async (key: string) => {
    const d = result?.templateDrafts.find((x) => x.key === key);
    if (!d) return;
    if (categories.length === 0) {
      try {
        const res = await fetch('/api/alimtalk/categories/template', { headers: { Authorization: `Bearer ${token()}` } });
        const data = await res.json().catch(() => ({}));
        if (data?.success) setCategories(data.categories || []);
      } catch { /* 분류는 등록 창에서 다시 고를 수 있다 */ }
    }
    setSeed({ key, data: { manageName: d.name, content: d.message, profile_id: senders[0]?.id || '' } });
  };

  const madeKeys = new Set([...(result?.created.map((c) => c.key) || []), ...(result?.skipped || [])]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="p-4 flex items-start gap-3 bg-gradient-to-r from-blue-50 via-sky-50 to-white">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-sky-500 flex items-center justify-center shrink-0"><Store className="w-5 h-5 text-white" /></div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-slate-900">카페24 주문 알림 세트</div>
          <div className="text-[11px] text-slate-500 mt-0.5">주문 안내 알림톡 넷과 재구매 · 재입고 문자 둘을 한 번에 만들어요. 모두 꺼진 채로 만들어져 확인한 뒤 켜면 돼요.</div>
        </div>
        {!result && (
          <button
            onClick={create}
            disabled={busy || !!lockedReason}
            className="shrink-0 px-3.5 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-sky-600 hover:from-blue-700 hover:to-sky-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : lockedReason ? <Lock className="w-4 h-4" /> : null}
            {busy ? '만드는 중' : '여섯 개 만들기'}
          </button>
        )}
      </div>

      <div className="px-4 pb-4 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
        {ITEMS.map((it) => {
          const made = madeKeys.has(it.key);
          const Icon = it.channel === 'kakao' ? MessageSquare : Smartphone;
          return (
            <div key={it.key} className={`rounded-xl border p-3 flex items-center gap-2.5 ${made ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-slate-50'}`}>
              <Icon className={`w-4 h-4 shrink-0 ${it.channel === 'kakao' ? 'text-amber-600' : 'text-sky-600'}`} />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-slate-900 flex items-center gap-1">{it.label}{made && <Check className="w-3.5 h-3.5 text-emerald-600" />}</div>
                <div className="text-[11px] text-slate-500">{it.when}</div>
              </div>
              {made && it.channel === 'kakao' && (
                <button onClick={() => openTemplate(it.key)} className="shrink-0 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-800 hover:bg-amber-50">
                  {done.has(it.key) ? '템플릿 저장함' : '템플릿 등록'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {lockedReason && !result && <div className="px-4 pb-4 -mt-1 text-[11px] text-rose-700">{lockedReason}</div>}
      {error && <div className="px-4 pb-4 -mt-1 text-[11px] text-rose-700">{error}</div>}
      {result && (
        <div className="px-4 pb-4 -mt-1 text-[11px] text-slate-600">
          {result.created.length > 0 ? `${result.created.length}개를 꺼진 채로 만들었어요` : '여섯 개 모두 이미 있어요'}
          {result.skipped.length > 0 && result.created.length > 0 ? ` · 이미 있던 ${result.skipped.length}개는 그대로 두었어요` : ''}
          . 알림톡은 템플릿이 카카오 승인을 받으면 여정에서 고르고 켜면 돼요.
        </div>
      )}

      {seed && (
        <AlimtalkTemplateFormV2
          template={seed.data}
          profiles={senders}
          categories={categories}
          onClose={() => setSeed(null)}
          onSuccess={() => {
            const key = seed.key;
            setSeed(null);
            setDone((s) => new Set(s).add(key));
          }}
        />
      )}
    </div>
  );
}
