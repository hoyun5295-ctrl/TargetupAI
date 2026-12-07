import { useRef, useState } from 'react';
import { FileSpreadsheet, Loader2 } from 'lucide-react';
import { tplApi, errText } from '../../tpl-api';

export type PresetListResult = { inserted: number; bad: number };

/**
 * 지정 당첨자 명단 올리기 한 곳(★ 1206 §26-4 C-2 · C-3) — 템플릿 마법사 명단 단계 · 룰렛 · 응모 추첨 편집기가 같은 단추 · 같은 안내.
 * 서버 = POST /api/dm/:id/winners/import(section_id = 이 섹션) · 지정 방식 템플릿 DM 은 명단이 있어야 보낼 수 있다(발행 관문 · 초안에서 올린다).
 * prizes = 경품(rank = 서버가 엑셀 등급과 견주는 번호 · 응모 추첨 = 저장된 등급 · 룰렛 = 당첨 칸 순서) · instant = 즉석 놀이(등급 꼭 · 고객 목록 번호만) · draw = 응모 추첨.
 * dirty = 저장 안 한 고침이 있음 → 올리기 0(서버는 저장된 섹션의 당첨 방식 · 경품으로 명단을 판정한다).
 */
export default function PresetListUpload({ dmId, dirty = false, sectionId, kind, prizes, onDone }: {
  dmId: string | null; dirty?: boolean; sectionId: string; kind: 'instant' | 'draw'; prizes: Array<{ rank: number; name: string }>; onDone?: (r: PresetListResult) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<PresetListResult | null>(null);
  const send = async (f: File) => {
    if (!dmId || dirty) return;
    setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('section_id', sectionId);
      const r = await tplApi.post(`/api/dm/${dmId}/winners/import`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      const out = { inserted: Number(r.data?.inserted) || 0, bad: Array.isArray(r.data?.parse_errors) ? r.data.parse_errors.length : 0 };
      setRes(out);
      onDone?.(out);
    } catch (e: any) { setErr(errText(e, '명단을 올리지 못했어요. 파일을 확인하고 다시 올려 주세요.')); } finally { setBusy(false); }
  };
  const ranks = [...prizes].sort((a, b) => a.rank - b.rank).map((p) => `${p.rank} = ${p.name.trim() || `${p.rank}등 경품`}`).join(' · ');
  // 같은 등급 번호가 두 경품에 있으면 엑셀 등급으로 경품을 가를 수 없다 = 등급을 고쳐 저장할 때까지 올리기 0(옛 편집기 · 손으로 적은 번호)
  const dup = [...new Set(prizes.map((p) => p.rank).filter((r, i, a) => a.indexOf(r) !== i))].sort((a, b) => a - b);
  return (
    <div className="space-y-2">
      <div className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
        엑셀 첫 줄에 「이름 · 전화번호 · 등급」 열을 두세요. 등급은 경품 번호예요{ranks ? `(${ranks})` : ''}.{' '}
        {kind === 'instant' ? '등급은 줄마다 꼭 넣고, 고객 목록에 있는 번호만 올릴 수 있어요. 명단 고객에게 먼저 보내야 그 몫이 지켜져요.' : '올린 명단의 고객이 당첨자가 돼요.'}
      </div>
      {dup.length > 0 ? (
        <div role="alert" className="text-[12.5px] text-rose-700 break-keep">등급 {dup.join(', ')}번이 경품 여러 개에 겹쳐 있어요. 경품마다 등급 번호를 다르게 고쳐 저장하면 명단을 올릴 수 있어요.</div>
      ) : dmId && !dirty ? (
        <>
          <button type="button" disabled={busy} onClick={() => ref.current?.click()}
            className="h-10 px-4 rounded-xl text-[13px] font-semibold text-slate-700 border border-slate-300 hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1.5">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}명단 엑셀 올리기
          </button>
          <input ref={ref} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(f); }} />
        </>
      ) : (
        <div className="text-[12px] text-slate-500">저장한 뒤 명단을 올릴 수 있어요.</div>
      )}
      {res && <div className="text-[13px] text-slate-800">당첨자 {res.inserted.toLocaleString()}명을 올렸어요{res.bad > 0 ? ` · 읽지 못한 줄 ${res.bad}개(이름 · 전화 확인)` : ''}.</div>}
      {err && <div role="alert" className="text-[12.5px] text-rose-700">{err}</div>}
    </div>
  );
}
