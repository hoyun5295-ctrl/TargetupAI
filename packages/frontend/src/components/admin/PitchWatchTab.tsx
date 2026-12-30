/**
 * PitchWatchTab — 제안 감시 (★2026-12-24 C209 Harold 「어떤 IP 에서 어디까지 뭘 봤고 뭘 눌렀는지」 · 「내 계정(ceo)만 볼 수 있는 메뉴」)
 *   위 = 외부 IP 허용 · 제안 메뉴를 켠 업체 · 켜고 끈 이력 / 아래 = 열람 한 번이 한 줄(줄을 누르면 한 일이 시간순으로 펼쳐진다).
 *   읽기 · 판정 = 서버(backend utils/pitch-watch.ts · 문 = isWatchLogViewer). 노출 게이팅은 부모(AdminDashboard)가 /api/admin/watch-log/access 로 한다.
 *   「맞춤 제안 주소」 상세이력 창(pages/PitchPage.tsx)도 같은 표(PitchWatchList)를 그 주소 하나로 쓴다.
 */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { formatKstMonthDayTime } from '../../utils/formatDate';
import { dwell } from './PublicVisitsSection';
import { useTeamPitchSettings, TEAM_PITCH_API, teamPitchHeaders } from './TeamPitchAdmin';
import {
  AdminLongText, AdminPill, AdminSegmented, AdminStat, AdminStatGrid, AdminTableEmpty, adminRowOpen, ADMIN_BTN_SM,
  ADMIN_NUM, ADMIN_TABLE, ADMIN_TBODY, ADMIN_TD, ADMIN_TD_FIRST, ADMIN_TH, ADMIN_TH_FIRST, ADMIN_THEAD, ADMIN_TR_OPEN,
} from './ui/admin-ui';

interface Step { at: string; kind: 'see' | 'click' | 'try' | 'view' | 'reply'; label: string; slide: number | null; seconds?: number; otherIp?: string }
interface Visit {
  seconds: number; far: number | null; total: number | null; slides: number[] | null; steps: Step[]; clicks: number;
  detailed: boolean; full: boolean; again: number; referrerHost: string | null; src: string | null; autoSuspect: boolean;
}
interface Row {
  key: string; at: string; type: 'open' | 'blocked' | 'signal' | 'reply'; what: string; page: string; pageName: string; company: string; loginId: string;
  places: number | null; ip: string; issuedIp: string; owner: string; device: string;
  office: boolean; restricted: boolean; externalAllow: boolean; offHours: boolean; alerted: boolean; robot: boolean;
  visit: Visit | null; reply: Step | null; openMissing: boolean;
}
interface HistoryRow { at: string; loginId: string; what: string; target: string }
interface WatchData { days: number; rows: Row[]; truncated: boolean; history?: HistoryRow[] }

const DAY_OPTIONS = [{ key: '1', label: '오늘' }, { key: '7', label: '7일' }, { key: '30', label: '30일' }, { key: '90', label: '90일' }] as const;
type Days = typeof DAY_OPTIONS[number]['key'];
const WHAT_TONE = { open: 'green', blocked: 'rose', signal: 'amber', reply: 'violet' } as const;
const STEP_TONE = { see: 'gray', click: 'blue', try: 'amber', view: 'gray', reply: 'violet' } as const;
const STEP_TEXT = { see: '봄', click: '누름', try: '시도', view: '봄', reply: '만나기 요청' } as const;
const clock = (iso: string) => new Date(iso).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const unitOf = (page: string) => (page === 'team' ? '칸' : '쪽');

function usePitchWatch(url: (days: string) => string) {
  const [days, setDays] = useState<Days>('7');
  const [data, setData] = useState<WatchData | null>(null);
  const [error, setError] = useState('');
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const my = ++turn.current;
    setError('');
    let next: WatchData | null = null;
    let why = '기록을 불러오지 못했습니다.';
    try {
      const r = await fetch(url(days), { headers: teamPitchHeaders() });
      const d = await r.json().catch(() => null);
      if (r.ok && d?.success) next = d;
      else why = d?.code === 'DB_MIGRATION_PENDING' ? '방문 기록 칸이 아직 없습니다. 배포 원장의 제안 감시 DDL 을 실행하면 열립니다.' : d?.error || why;
    } catch { /* 아래에서 안내 */ }
    if (my !== turn.current) return;   // 늦게 온 앞 요청의 답은 버린다
    if (next) setData(next); else setError(why);
  }, [url, days]);
  useEffect(() => { void reload(); return () => { turn.current += 1; }; }, [reload]);
  // 고른 기간과 같은 자료만 그린다(다른 기간을 고르다 실패해도 옛 기간 자료를 그 기간인 것처럼 보이지 않는다)
  return { days, setDays, shown: data && String(data.days) === days ? data : null, error, reload };
}

/** 쪽마다 머문 시간 막대(가장 오래 본 쪽 = 주황) */
function SlideTimes({ slides, total, unit }: { slides: number[]; total: number | null; unit: string }) {
  const list = Array.from({ length: Math.max(total ?? 0, slides.length) }, (_, i) => slides[i] ?? 0);
  const top = Math.max(0, ...list);
  return (
    <ol className="space-y-1.5" aria-label={`${unit}별 머문 시간`}>
      {list.map((n, i) => (
        <li key={i} className="flex items-center gap-2.5 text-[12.5px] tabular-nums">
          <span className="w-9 shrink-0 text-right text-gray-500">{i + 1}{unit}</span>
          <span className="flex-1 h-2 rounded-full bg-gray-200 overflow-hidden" aria-hidden="true">
            <span className={`block h-full rounded-full ${n > 0 && n === top ? 'bg-[#FF5A1F]' : 'bg-gray-700'}`} style={{ width: `${top > 0 ? (n / top) * 100 : 0}%` }} />
          </span>
          <span className={`w-16 shrink-0 text-right ${n > 0 ? 'font-semibold text-gray-900' : 'text-gray-400'}`}>{dwell(n)}</span>
        </li>
      ))}
    </ol>
  );
}

/** 펼친 줄 — 연 때부터 한 일을 시간순으로 · 옆에 쪽별 머문 시간 */
function RowDetail({ row }: { row: Row }) {
  const v = row.visit;
  const unit = unitOf(row.page);
  const steps = v?.steps ?? (row.reply ? [row.reply] : []);
  const facts = [
    v?.src === 'one' && '「윗분께 드리는 한 장」 링크로 열었습니다',
    row.restricted && '사무실 밖에서는 막히는 계정입니다',
    row.alerted && '대표 번호로 알리는 대상입니다(같은 일은 30분에 한 번)',
    row.issuedIp && row.issuedIp !== row.ip && `주소를 받은 IP ${row.issuedIp}`,
    v && v.again > 1 && `같은 브라우저로 ${v.again}번 열었습니다`,
    v?.referrerHost && `들어온 곳 ${v.referrerHost}`,
    row.openMissing && '연 기록 없이 화면 신호만 남은 방문입니다',
  ].filter(Boolean) as string[];
  const note = !v
    ? row.type === 'reply' ? '고른 기간보다 먼저 열어 둔 화면에서 누른 요청입니다. 기간을 늘리면 본 내용과 함께 보입니다.'
      : row.type === 'open' ? '화면 기록이 없습니다. 주소를 미리 읽는 로봇이거나, 페이지가 뜨기 전에 닫은 것입니다.' : '페이지가 열리지 않은 시도라 본 내용이 없습니다.'
    : !v.detailed ? '누른 것을 남기기 전의 방문입니다. 머문 시간과 본 곳만 있습니다.'
      : v.steps.length === 0 ? '연 뒤 1초 안에 닫았거나 화면이 가려져 있었습니다.' : '';
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-x-10 gap-y-5">
      <div className="min-w-0">
        <p className="text-[12.5px] font-semibold text-gray-900 mb-2">한 일</p>
        <ol className="space-y-1.5 text-[13px]">
          <li className="flex items-baseline gap-2.5">
            <time className="w-16 shrink-0 tabular-nums text-gray-500">{clock(row.at)}</time>
            <AdminPill tone={WHAT_TONE[row.type]}>{row.what}</AdminPill>
            <span className="min-w-0 text-gray-700 break-words">{[row.ip, row.owner, row.device].filter(Boolean).join(' · ')}</span>
          </li>
          {steps.map((s, i) => (
            <li key={i} className="flex items-baseline gap-2.5">
              <time className="w-16 shrink-0 tabular-nums text-gray-500">{clock(s.at)}</time>
              <AdminPill tone={STEP_TONE[s.kind]}>{STEP_TEXT[s.kind]}</AdminPill>
              <span className="min-w-0 text-gray-900 break-words">
                {s.kind === 'see' ? <>{s.slide}{unit}{s.label && ` · ${s.label}`} <b className="font-semibold tabular-nums">{dwell(s.seconds ?? 0)}</b></>
                  : <><b className="font-semibold">{s.label}</b>{s.slide !== null && <span className="text-gray-500"> · {s.slide}{unit}에서</span>}</>}
                {s.otherIp && <span className="text-rose-600"> · 다른 IP {s.otherIp}</span>}
              </span>
            </li>
          ))}
        </ol>
        {note && <p className="mt-2 text-[12.5px] text-gray-500 break-keep">{note}</p>}
        {v?.full && <p className="mt-2 text-[12.5px] text-gray-500 break-keep">한 일이 많아 앞의 {v.steps.length}개까지만 남았습니다. 머문 시간은 끝까지 셉니다.</p>}
        {facts.length > 0 && <p className="mt-3 text-[12.5px] text-gray-500 break-keep">{facts.join(' · ')}</p>}
      </div>
      {v?.slides && (
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-gray-900 mb-2">{unit}별 머문 시간</p>
          <SlideTimes slides={v.slides} total={v.total} unit={unit} />
        </div>
      )}
    </div>
  );
}

/** 열람 한 번이 한 줄 — single = 맞춤 제안 주소 하나(페이지 · 업체 칸을 뺀다) */
function WatchTable({ watch, single }: { watch: ReturnType<typeof usePitchWatch>; single?: boolean }) {
  const { days, setDays, shown, error } = watch;
  const [openKey, setOpenKey] = useState<string | null>(null);
  const rows = shown?.rows ?? [];
  const opens = rows.filter((r) => r.type === 'open');
  const spread = new Set(rows.filter((r) => (r.places ?? 0) >= 2).map((r) => r.page));
  const heads = ['시각', '무엇', ...(single ? [] : ['페이지']), '누가', 'IP', '어디까지', '머문 시간', '누른 것', '회선 주인', '기기'];
  return (
    <section className="bg-white rounded-xl border border-gray-200/80 overflow-hidden" aria-label="열람 기록">
      <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-gray-900">열람 기록</h3>
          <p className="text-xs text-gray-500 mt-0.5 break-keep">줄을 누르면 본 곳과 누른 것이 시간순으로 펼쳐집니다. 머문 시간은 화면이 실제로 보이던 시간입니다.</p>
        </div>
        <AdminSegmented value={days} options={DAY_OPTIONS} onChange={(d) => { setOpenKey(null); setDays(d); }} />
      </div>
      <AdminStatGrid>
        <AdminStat label="열람" value={shown ? opens.length.toLocaleString() : '-'} unit="번" />
        <AdminStat label="연 IP" value={shown ? new Set(opens.map((r) => r.ip).filter(Boolean)).size.toLocaleString() : '-'} unit="곳" />
        <AdminStat label="막힘 · 따로 남은 시도" value={shown ? rows.filter((r) => r.type === 'blocked' || r.type === 'signal').length.toLocaleString() : '-'} unit="번" />
        <AdminStat label="여러 곳에서 열린 주소" value={shown ? spread.size.toLocaleString() : '-'} unit="개" tone={spread.size > 0 ? 'rose' : 'gray'} />
      </AdminStatGrid>
      {shown?.truncated && <p className="px-5 py-2 text-xs text-amber-700 bg-amber-50 border-t border-amber-100">기록이 많아 가장 최근 것부터 일부만 보입니다. 기간을 줄이면 빠짐없이 볼 수 있습니다.</p>}
      <div className="overflow-x-auto [container-type:inline-size] border-t border-gray-100">
        <table className={ADMIN_TABLE}>
          <thead className={ADMIN_THEAD}>
            <tr>{heads.map((h, i) => <th key={h} className={`${i ? ADMIN_TH : ADMIN_TH_FIRST} ${h === '머문 시간' || h === '누른 것' || h === '어디까지' ? 'text-right' : ''}`}>{h}</th>)}</tr>
          </thead>
          <tbody className={ADMIN_TBODY}>
            {error && <tr><td colSpan={heads.length} className="px-5 py-10 text-center text-[13px] text-rose-600 !whitespace-normal">{error}</td></tr>}
            {!error && !shown && <AdminTableEmpty colSpan={heads.length}>불러오는 중</AdminTableEmpty>}
            {shown && rows.length === 0 && <AdminTableEmpty colSpan={heads.length}>이 기간에 남은 기록이 없습니다.</AdminTableEmpty>}
            {rows.map((r) => {
              const open = openKey === r.key;
              const v = r.visit;
              const unit = unitOf(r.page);
              return (
                <Fragment key={r.key}>
                  <tr {...adminRowOpen(() => setOpenKey(open ? null : r.key))} aria-expanded={open} className={ADMIN_TR_OPEN}>
                    <td className={`${ADMIN_TD_FIRST} tabular-nums text-gray-700`}>
                      <ChevronRight className={`inline-block w-3.5 h-3.5 -ml-1 mr-1 text-gray-400 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
                      {formatKstMonthDayTime(r.at)}{r.offHours && <span className="ml-1.5"><AdminPill tone="amber">시간 외</AdminPill></span>}
                    </td>
                    <td className={ADMIN_TD}>
                      <AdminPill tone={WHAT_TONE[r.type]}>{r.what}</AdminPill>
                      {r.reply && r.type !== 'reply' && <span className="ml-1.5"><AdminPill tone="violet">만나기 요청</AdminPill></span>}
                      {v?.src === 'one' && <span className="ml-1.5"><AdminPill>윗분용 링크</AdminPill></span>}
                    </td>
                    {!single && <td className={`${ADMIN_TD} text-gray-900`}><AdminLongText text={r.pageName} max={190} rowOpens /></td>}
                    <td className={ADMIN_TD}>
                      {r.company && <span className="text-gray-900 mr-1.5">{r.company}</span>}
                      {r.loginId ? <span className="text-gray-500">{r.loginId}</span> : !r.company && (r.robot ? <span className="text-gray-400">로봇</span>
                        : v?.autoSuspect ? <AdminPill tone="amber">자동 접속 의심</AdminPill> : <span className="text-gray-400">로그인 흔적 없음</span>)}
                    </td>
                    <td className={`${ADMIN_TD} tabular-nums`}>
                      {r.ip || '-'}
                      {r.office ? <span className="ml-1.5"><AdminPill>사무실</AdminPill></span> : r.restricted && r.type === 'open' && <span className="ml-1.5"><AdminPill tone="amber">외부 허용</AdminPill></span>}
                      {!r.robot && (r.places ?? 0) >= 2 && <span className="ml-1.5"><AdminPill tone="rose">{r.places}곳에서 열림</AdminPill></span>}
                    </td>
                    <td className={`${ADMIN_TD} ${ADMIN_NUM}`}>
                      {v?.far ? <><b className={`font-semibold ${v.total && v.far >= v.total ? 'text-[#C8410C]' : 'text-gray-900'}`}>{v.far}</b>{v.total ? `/${v.total}` : ''}{unit}</> : <span className="text-gray-400">{r.type === 'open' ? '화면 기록 없음' : '-'}</span>}
                    </td>
                    <td className={`${ADMIN_TD} ${ADMIN_NUM}`}>{v ? <b className="font-semibold text-gray-900">{dwell(v.seconds)}</b> : <span className="text-gray-400">-</span>}</td>
                    <td className={`${ADMIN_TD} ${ADMIN_NUM}`}>{v?.detailed ? <><b className={`font-semibold ${v.clicks ? 'text-gray-900' : 'text-gray-400'}`}>{v.clicks}</b>번</> : <span className="text-gray-400">-</span>}</td>
                    <td className={ADMIN_TD}><AdminLongText text={r.owner || '-'} max={150} rowOpens /></td>
                    <td className={ADMIN_TD}><AdminLongText text={r.device || '-'} max={150} rowOpens /></td>
                  </tr>
                  {open && (
                    <tr className="bg-gray-50/70">
                      <td colSpan={heads.length} className="p-0"><div className="sticky left-0 w-[100cqw] px-5 py-4 whitespace-normal"><RowDetail row={r} /></div></td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** 맞춤 제안 주소 하나의 상세이력(pages/PitchPage.tsx 창) */
export function PitchWatchList({ url }: { url: (days: string) => string }) {
  return <WatchTable watch={usePitchWatch(url)} single />;
}

const WATCH_URL = (days: string) => `${TEAM_PITCH_API}/watch?days=${days}`;
const HISTORY_FIRST = 5;

export default function PitchWatchTab() {
  const { settings: loaded, failed, reload } = useTeamPitchSettings();
  const settings = loaded?.watcher ? loaded : null;
  const watch = usePitchWatch(WATCH_URL);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [allHistory, setAllHistory] = useState(false);

  async function toggleExternal() {
    if (busy || !settings) return;
    setBusy(true);
    setErr('');
    try {
      const r = await fetch(`${TEAM_PITCH_API}/external`, { method: 'PUT', headers: teamPitchHeaders(true), body: JSON.stringify({ allow: !settings.externalAllow }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || typeof d.externalAllow !== 'boolean') throw new Error(d.error || '설정을 바꾸지 못했습니다.');
    } catch (e: any) {
      setErr(e?.message || '설정을 바꾸지 못했습니다.');
    }
    // 서버는 바꿨는데 답만 끊겼을 수 있다 — 성공 · 실패 모두 서버 값을 다시 읽어 그린다
    await Promise.all([reload(), watch.reload()]);
    setBusy(false);
  }

  const history = watch.shown?.history ?? [];
  return (
    <div className="space-y-4">
      <section className="bg-white rounded-xl border border-gray-200/80 overflow-hidden" aria-label="제안 메뉴 설정">
        <div className="px-5 py-4 flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-semibold text-gray-900">Team 제안 메뉴</h3>
            {settings ? (
              <p className="text-xs text-gray-500 mt-0.5 break-keep">
                켠 업체의 hanjul.ai 헤더에 「Team 한줄로」 메뉴가 생깁니다. {settings.restrictedIds.join(', ') || '없음'} 계정은 사무실 IP 에서만 보이고, 외부 IP 허용을 켜 둔 동안은 밖에서도 보입니다.
                {settings.pageUpdatedAt ? ` 페이지 올린 때 ${formatKstMonthDayTime(settings.pageUpdatedAt)}.` : ' 아직 서버에 페이지가 없습니다.'}
              </p>
            ) : (
              <p role={failed ? 'alert' : undefined} className={`text-xs mt-0.5 break-keep ${failed ? 'text-rose-600' : 'text-gray-400'}`}>
                {failed ? '설정을 읽지 못해 외부 IP 허용이 켜져 있는지 확인할 수 없습니다. 잠시 뒤 이 화면을 다시 열어 확인해 주세요.' : '설정을 불러오는 중'}
              </p>
            )}
          </div>
          {settings && (
            <button type="button" role="switch" aria-checked={settings.externalAllow} disabled={busy} onClick={() => void toggleExternal()}
              className={`shrink-0 h-10 px-4 rounded-lg text-sm font-semibold border transition-colors disabled:opacity-50 ${settings.externalAllow ? 'bg-amber-50 border-amber-300 text-amber-800' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
              외부 IP 허용 {settings.externalAllow ? '켜짐 · 끄기' : '꺼짐 · 켜기'}
            </button>
          )}
        </div>
        {err && <p role="alert" className="px-5 py-2 text-xs text-rose-600 border-t border-gray-100">{err}</p>}
        {settings && (
          <div className="px-5 py-3 border-t border-gray-100 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-gray-500 mr-1">켠 업체</span>
            {settings.companies.length === 0 ? <span className="text-xs text-gray-400">없음 · 고객사 관리에서 「제안 메뉴 켜기」</span>
              : settings.companies.map((c) => <AdminPill key={c.id} tone="green">{c.name}</AdminPill>)}
          </div>
        )}
        <div className="px-5 py-3 border-t border-gray-100">
          <p className="text-xs text-gray-500 mb-1.5">켜고 끈 이력</p>
          {!watch.shown ? <p className="text-xs text-gray-400">{watch.error ? '불러오지 못했습니다.' : '불러오는 중'}</p>
            : history.length === 0 ? <p className="text-xs text-gray-400">아래에서 고른 기간에 켜거나 끈 일이 없습니다.</p> : (
              <ul className="space-y-1 text-[13px]">
                {(allHistory ? history : history.slice(0, HISTORY_FIRST)).map((h, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-2.5">
                    <time className="tabular-nums text-gray-500">{formatKstMonthDayTime(h.at)}</time>
                    <span className="text-gray-900 font-medium">{h.what}</span>
                    {h.target && <span className="text-gray-700">{h.target}</span>}
                    <span className="text-gray-500">{h.loginId || '알 수 없음'}</span>
                  </li>
                ))}
              </ul>
            )}
          {history.length > HISTORY_FIRST && (
            <button type="button" className={`${ADMIN_BTN_SM} mt-2`} onClick={() => setAllHistory(!allHistory)}>{allHistory ? '접기' : `${history.length}건 모두 보기`}</button>
          )}
        </div>
      </section>
      <WatchTable watch={watch} />
    </div>
  );
}
