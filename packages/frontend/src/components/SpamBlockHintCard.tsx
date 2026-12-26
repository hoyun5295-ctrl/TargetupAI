/**
 * SpamBlockHintCard — 스팸 검사가 막혔을 때 「막혔을 수 있는 부분」 + 「도착하는 글 찾기」 카드
 *   (★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §8-1 · ★2026-12-22 C202 찾기 = 스팸 문안 고치기 엔진 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §7-1)
 *
 * 의심 부분 = 서버 GET /api/spam-filter/tests/:id 의 hints 그대로(기록으로 좁힌 조각). 찾기 = /api/spam-fix(진행 · 물음 · 결과 부품 = SpamFixView · 화면 /spam-fix 와 같은 것).
 * 찾기 = 막힌 무료 체험 검사에서만(★2026-12-26 Harold · 유료 회사 = AI 오퍼레이터의 카드 /spam-fix · 열렸는지는 서버의 fix.can) · 막힌 검사마다 한 번 · 결과 아래 요금제 안내.
 * 찾기 단추 · [작성 칸에 넣기] = 검사 창을 연 화면이 원문(template)과 받기(onApply)를 넘길 때만.
 * ⛔ 추정과 확인을 섞지 않는다 — 의심 = 「막혔을 수 있는 부분」 · 확인 = 「도착했어요」 · 「막는 부분」.
 * ⛔ 모델명 · 우리 쪽 원인 단정 0 · 색 = 흰 바탕 · 검정 · 주황 하나.
 */
import { useState, type ReactNode } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { carrierLabel } from '../utils/send-checks';
import { studioPost } from '../lib/studio-api';
import SpamFixView, { FixWithout, useFixRun, FIX_GHOST, FIX_PRIMARY } from './spam-fix/SpamFixView';

export interface SpamHintSuspect { token: string; kind: 'url' | 'new_vs_passed' | 'rule' | 'other'; line: number; demoted?: boolean }
export interface SpamHintCarrier { carrier: string; suspects: SpamHintSuspect[]; baseline: { at: string } | null }
/** fix = 이 창에서 찾기를 새로 할 수 있는가(체험 검사 · 열린 회사 · 아직 안 써 본 검사) · 이 검사에서 시작한 찾기 */
export interface SpamBlockHints { sendable: boolean; carriers: SpamHintCarrier[]; fix?: { can: boolean; runId: string | null } }

/** 미리 보기 글에 칠할 조각 — 앞으로 둔 의심 조각(sus) · 뒤로 민 조각(dem) */
export function hintMarks(h: SpamBlockHints | null | undefined): { sus: string[]; dem: string[] } {
  const c = h?.carriers?.[0];
  if (!c) return { sus: [], dem: [] };
  const live = c.suspects.filter((s) => !s.demoted && s.kind !== 'other');
  return { sus: live.map((s) => s.token), dem: c.suspects.filter((s) => s.demoted).map((s) => s.token) };
}

/** 미리 보기 글에서 칠할 조각을 <mark> 로 감싼다(대소문자 무시 · 긴 조각 먼저) */
export function markText(text: string, marks: { sus: string[]; dem: string[] }): ReactNode {
  const kind = new Map<string, 'sus' | 'dem'>();
  for (const t of marks.dem) kind.set(t.toLowerCase(), 'dem');
  for (const t of marks.sus) kind.set(t.toLowerCase(), 'sus');
  const keys = [...kind.keys()].filter((k) => k.length >= 2).sort((a, b) => b.length - a.length);
  if (!text || keys.length === 0) return text;
  const re = new RegExp(`(${keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(re).map((part, i) => {
    const k = kind.get(part.toLowerCase());
    if (!k) return part;
    return <mark key={i} className={k === 'sus' ? 'bg-rose-100 text-rose-800 rounded-[3px] px-0.5' : 'bg-stone-200 text-stone-600 rounded-[3px] px-0.5'}>{part}</mark>;
  });
}

const showToken = (t: string) => t.replace(/^https?:\/\//i, '');
const kstMonthDay = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
};
const uniq = (list: string[]) => [...new Set(list)];

/** 요금제 안내 — 새 탭으로 연다(작성 중인 글 · 고친 글이 그대로 남는다) */
export function PlanLink() {
  return <a href="/pricing" target="_blank" rel="noreferrer" className={FIX_GHOST}>요금제 알아보기<ArrowRight className="w-4 h-4" /></a>;
}

function Codes({ items }: { items: string[] }) {
  return (
    <span className="flex flex-wrap gap-1 mt-1">
      {items.slice(0, 6).map((t) => (
        <code key={t} className="text-[11.5px] font-mono bg-stone-100 text-stone-800 ring-1 ring-inset ring-stone-200 rounded-[6px] px-1.5 py-0.5 break-all">{t}</code>
      ))}
    </span>
  );
}

interface Props {
  testId: string;
  hints: SpamBlockHints;
  isAd: boolean;
  /** 원문(변수 칸 그대로인 지금 작성 칸 글 · 제목) — 검사 창을 연 화면이 넘길 때만 찾기 · 넣기 단추가 보인다 */
  template?: { body: string; subject: string; sample: Record<string, string> } | null;
  /** 넣기 — 고친 글을 작성 칸에 넣는다(3사 도착을 이미 확인한 글이라 다시 검사하지 않는다) · 못 넣으면 사유 문장을 돌려준다(없으면 null) */
  onApply?: (body: string, subject: string | null) => string | null;
}
/** 서버가 일감에 담는 꼴(줄 끝 · 글 끝 빈칸) — 작성 칸 글이 시작한 글과 같은지 볼 때 */
const plain = (t: string) => t.replace(/\r\n?/g, '\n').replace(/\s+$/, '');

export default function SpamBlockHintCard({ testId, hints, isAd, template, onApply }: Props) {
  const [started, setStarted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const canAct = !!template && !!onApply;
  const runId = canAct ? started ?? hints?.fix?.runId ?? null : null;
  const { run, gone, again } = useFixRun(runId);
  if (!hints?.carriers?.length) return null;

  // 의심 부분(A) — 막힌 통신사 전부에서 모은다(같은 조각은 한 번)
  const live = hints.carriers.flatMap((c) => c.suspects.filter((s) => !s.demoted));
  const urls = uniq(live.filter((s) => s.kind === 'url').map((s) => showToken(s.token)));
  const fresh = uniq(live.filter((s) => s.kind === 'new_vs_passed').map((s) => s.token));
  const rules = uniq(live.filter((s) => s.kind === 'rule').map((s) => s.token));
  const base = hints.carriers.find((c) => c.baseline);
  const demoted = uniq(hints.carriers.flatMap((c) => c.suspects.filter((s) => s.demoted).map((s) => showToken(s.token))));
  const rows: Array<{ title: string; codes: string[] }> = [];
  if (urls.length) rows.push({ title: '글 속 주소예요', codes: urls });
  if (fresh.length && base?.baseline) rows.push({ title: `지난 ${kstMonthDay(base.baseline.at)} ${carrierLabel(base.carrier)}에 도착한 글에는 없던 부분이에요`, codes: fresh });
  if (rules.length) rows.push({ title: '등록된 차단정보와 같은 부분이에요', codes: rules });

  const start = async () => {
    if (!template || busy) return;
    setBusy(true); setErr('');
    const r = await studioPost('/api/spam-fix/runs', { testId, body: template.body, subject: template.subject, sample: template.sample, isAd });
    setBusy(false);
    if (r.ok) setStarted(r.data.id); else setErr(r.data.error || '지금은 찾을 수 없어요. 잠시 뒤 다시 해 주세요.');
  };
  const canPut = run?.end?.kind === 'found';
  // 이 체험 검사의 찾기를 썼다(답을 냈다) = 요금제 안내 · 답을 못 낸 끝(응답 없음 · 접수 거절 · 멈춤) = 다시 찾기
  const used = !!run?.end && !run.end.retry;
  const apply = () => {
    if (!run?.end?.body || !template || !onApply) return;
    // 시작한 글과 지금 작성 칸 글이 다르면 넣지 않는다(그 사이 고친 글을 덮지 않는다)
    const same = plain(template.body) === run.source.body && (!run.source.subject || template.subject.replace(/\s+/g, ' ').trim() === run.source.subject);
    setErr(same ? onApply(run.end.body, run.end.subject === run.source.subject ? null : run.end.subject) ?? '' : '글이 바뀌어 넣을 수 없어요. 복사해서 써 주세요.');
  };

  return (
    <div className="rounded-[14px] border border-stone-200 bg-white p-3.5 break-keep">
      <div className="flex items-center gap-1.5 flex-wrap">
        <b className="text-[13.5px] font-extrabold text-stone-900">막혔을 수 있는 부분</b>
        <span className="text-[10px] font-extrabold text-amber-700 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded px-1.5 py-px">NEW</span>
        <span className="ml-auto flex flex-wrap gap-1">
          {hints.carriers.map((c) => (
            <span key={c.carrier} className="text-[11.5px] font-bold text-stone-800 bg-stone-100 ring-1 ring-inset ring-stone-200 rounded-full px-2 py-0.5">{carrierLabel(c.carrier)}</span>
          ))}
        </span>
      </div>
      <p className="text-[12px] text-stone-500 mt-1 leading-relaxed">통신사는 막은 이유를 알려 주지 않아요. 한줄로가 기록으로 좁힌 부분이에요.</p>

      {rows.length > 0 && (
        <ol className="mt-2.5 flex flex-col gap-2">
          {rows.map((r, i) => (
            <li key={r.title} className="flex gap-2.5">
              <span className="w-5 h-5 rounded-full bg-stone-900 text-white text-[11px] font-bold grid place-items-center shrink-0 mt-px">{i + 1}</span>
              <div className="min-w-0">
                <b className="text-[12.5px] font-bold text-stone-800">{r.title}</b>
                <Codes items={r.codes} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {!base && <p className="text-[11.5px] text-stone-500 mt-2">견줄 만한 지난 글이 없어요.</p>}
      {demoted.length > 0 && (
        <p className="text-[11.5px] text-stone-500 mt-1 leading-relaxed">
          바꿔 봤는데도 막혔던 부분이에요: {demoted.slice(0, 6).map((t, i) => <span key={t}>{i > 0 && ', '}<s>{t}</s></span>)}
        </p>
      )}

      {/* 도착하는 글 찾기 — 시작 전 · 다시 찾기(답을 못 낸 끝) */}
      {run?.end?.body === null && <p className="mt-3 text-[12.5px] font-semibold text-stone-800 leading-relaxed">{run.end.text}</p>}
      {run && <FixWithout run={run} />}
      {canAct && (run ? run.end?.retry : hints.fix?.can && (!runId || !!gone)) && (
        <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 flex flex-col gap-2">
          <button type="button" onClick={() => void start()} disabled={busy} className={`${FIX_PRIMARY} w-full`}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}{run ? '다시 찾기' : '도착하는 글 찾기'}
          </button>
          <p className="text-[12px] text-stone-600 leading-relaxed">막는 부분을 찾아 바꾸고, 세 통신사에 도착하는지 확인해요. 보통 10분 안팎이고 어려운 글은 더 걸려요. 요금은 받지 않아요.</p>
        </div>
      )}
      {run && run.end?.body !== null && (
        <div className="mt-3 rounded-xl border border-stone-200 px-3 py-3">
          <SpamFixView run={run} again={again} quietCopy={canPut} actions={canPut && <button type="button" onClick={apply} className={FIX_PRIMARY}>작성 칸에 넣기</button>} />
        </div>
      )}
      {used && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="flex-1 min-w-[200px] text-[12.5px] text-stone-700 leading-relaxed">요금제에 가입하면 막힌 글을 AI 오퍼레이터에서 계속 고쳐 쓸 수 있어요.</p>
          <PlanLink />
        </div>
      )}

      {err && <p className="mt-2 text-[12px] text-rose-600">{err}</p>}
    </div>
  );
}
