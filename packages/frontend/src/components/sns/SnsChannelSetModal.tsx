// SnsChannelSetModal — 채널마다 따로 쓰기(★ 2026-12-06 Team 한줄로 설계 §26-6 · 한줄로AI 화면 판)
//
// 글 상자의 글(또는 사진) 하나로 고른 채널마다 그 채널 말로 따로 쓴다. 처리 = 서버 POST /sns/channel-set 한 곳(Team 하람과 같은 함수).
//   - 열면 바로 쓴다(1클릭) · 채널 칩 · 인스타그램 한 장/여러 장을 바꾸면 [다시 쓰기]
//   - 탭마다 고치기 · 연결 채널 = [이 채널에 올리기](지금 POST /sns/posts · 그 채널 글 · 그 채널 계정)
//   - 블로그 · 카카오 채널 소식 = [글 복사] · [사진 내려받기](API 없음 · 붙여 넣기)
//   - 채널 말투 = 탭 머리에서 고르면 저장(PATCH /sns/voice) + 그 채널만 다시 씀
//   - 태그 후보 = [자주 쓰는 태그에 넣기](PATCH /sns/tag-set) · 글 · 태그 칸에는 들어가지 않는다
// ⛔ native dialog 0 · 크레딧 0(서버 단가 없음) · 원문 밖 사실은 서버 거름이 뺀다(뺀 칸 = 탭 안내 줄).
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Sparkles, Loader2, RefreshCw, Send, Copy, Download, Plus, AlertTriangle, Check, Info } from 'lucide-react';
import SnsChannelLogo from './SnsChannelLogo';
import { useToast } from '../ToastProvider';
import { buildSnsCaption, snsAccountName, type SnsAccount, type SnsSpec } from '../../utils/sns-view';
import { newSnsComposeId } from '../../utils/sns-draft';
import { OUI_BTN_PRIMARY, OUI_BTN_OUTLINE, OUI_BTN_GHOST } from '../../utils/operator-ui';

type Channel = 'instagram' | 'threads' | 'facebook_page' | 'x' | 'naver_blog' | 'kakao_channel';
type Voice = 'haeyo' | 'banmal' | 'hamnida';
const CONNECTED: Channel[] = ['instagram', 'threads', 'facebook_page', 'x'];
const PASTE: Channel[] = ['naver_blog', 'kakao_channel'];
const PASTE_LABEL: Record<string, string> = { naver_blog: '네이버 블로그', kakao_channel: '카카오 채널 소식' };
const VOICES: Array<{ value: Voice; label: string }> = [{ value: 'haeyo', label: '해요체' }, { value: 'banmal', label: '반말' }, { value: 'hamnida', label: '합니다체' }];

type Fields = {
  caption?: string; text?: string; tags?: string[]; slides?: Array<{ text: string }>;
  title?: string; sections?: Array<{ heading: string; body: string; photo: number | null }>;
  cards?: Array<{ text: string; link: string }>;
};
interface SetResult { channels: Partial<Record<Channel, Fields>>; notes: Partial<Record<Channel, string[]>>; tagIdeas: string[]; imageText: string[]; voices: Partial<Record<Channel, Voice>> }
interface MediaRef { id: string; kind: 'image' | 'video'; previewUrl: string | null; aiNotice: boolean }

interface Props {
  open: boolean;
  onClose: () => void;
  /** 글 상자의 글 그대로(면허) */
  message: string;
  media: MediaRef[];
  /** 연결된(active) 계정 */
  accounts: SnsAccount[];
  specs: SnsSpec[];
  /** 자주 쓰는 태그 세트가 바뀌면(태그 후보 넣기) 글 상자 쪽 세트도 같이 */
  onTagSetSaved: (tags: string[]) => void;
  onPublished: () => void;
}

const token = () => localStorage.getItem('token');
const jsonHeaders = () => ({ Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' });
const isConnected = (c: Channel) => (CONNECTED as string[]).includes(c);
const bodyOf = (c: Channel, f: Fields) => String((c === 'instagram' ? f.caption : f.text) ?? '');

/** 붙여 넣기 채널 글(블로그 = 제목 · 소제목 · 본문 · [사진 n] · 태그 / 카카오 = 카드마다 글 · 링크) */
function pasteText(c: Channel, f: Fields): string {
  if (c === 'naver_blog') {
    const parts = [f.title || ''];
    for (const s of f.sections || []) parts.push([s.heading, s.body, s.photo ? `[사진 ${s.photo}]` : ''].filter(Boolean).join('\n'));
    if (f.tags?.length) parts.push(f.tags.map((t) => `#${t}`).join(' '));
    return parts.filter(Boolean).join('\n\n');
  }
  return (f.cards || []).map((k, i) => [`${i + 1}. ${k.text}`, k.link].filter(Boolean).join('\n')).join('\n\n');
}

export default function SnsChannelSetModal({ open, onClose, message, media, accounts, specs, onTagSetSaved, onPublished }: Props) {
  const toast = useToast();
  const images = media.filter((m) => m.kind === 'image');
  const connectedHere = useMemo(() => CONNECTED.filter((c) => accounts.some((a) => a.platform === c && a.status === 'active')), [accounts]);
  const [chosen, setChosen] = useState<Channel[]>([]);
  const [igFormat, setIgFormat] = useState<'single' | 'carousel'>('single');
  const [busy, setBusy] = useState<'all' | Channel | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [res, setRes] = useState<SetResult | null>(null);
  const [tab, setTab] = useState<Channel | null>(null);
  const [accountOf, setAccountOf] = useState<Partial<Record<Channel, string>>>({});
  const [posting, setPosting] = useState<Channel | null>(null);
  const [posted, setPosted] = useState<Partial<Record<Channel, boolean>>>({});
  const [tagBusy, setTagBusy] = useState<string | null>(null);
  const composeIds = useRef<Partial<Record<Channel, string>>>({});
  const gen = useRef(0);
  const genIg = useRef<'single' | 'carousel'>('single');        // 화면의 인스타 글을 쓴 형식(게시 사진 수가 이 형식을 따른다)
  const unsure = useRef<Partial<Record<Channel, true>>>({});     // 올리기 결과를 못 받은 채널 → 다시 열어도 같은 composeId 로 확인
  const openKey = useRef('');
  const postSeq = useRef(0);                                      // 올리기 누름 차례(올리는 중 표시 = 마지막 누름이 내린다)
  // 결과를 못 받은 채널이 남은 채로 다른 글을 열면 그 글 판을 글 열쇠마다 맡겨 둔다(돌아오면 같은 글 · 같은 composeId 로 되살림 · 두 번 올라가지 않음)
  const parked = useRef(new Map<string, { res: SetResult; composeIds: Partial<Record<Channel, string>>; unsure: Partial<Record<Channel, true>>; chosen: Channel[]; igFormat: 'single' | 'carousel'; genIg: 'single' | 'carousel'; accountOf: Partial<Record<Channel, string>>; posted: Partial<Record<Channel, boolean>> }>());

  const labelOf = (c: Channel) => specs.find((s) => s.platform === c)?.label || PASTE_LABEL[c] || c;

  const run = async (channels: Channel[], format: 'single' | 'carousel', only?: Channel) => {
    if (!channels.length) { setNote('글을 쓸 채널을 하나 이상 골라 주세요.'); return; }
    const my = ++gen.current;
    setBusy(only ?? 'all');
    setNote(null);
    try {
      const r = await fetch('/api/sns/channel-set', {
        method: 'POST', headers: jsonHeaders(),
        body: JSON.stringify({ message, channels: only ? [only] : channels, mediaIds: media.map((m) => m.id), formats: { instagram: format }, slideCount: Math.max(2, images.length) }),
      });
      const data = await r.json().catch(() => null);
      if (my !== gen.current) return;
      if (!r.ok || !data?.success) {
        if (only) setRes((prev) => (prev ? { ...prev, notes: { ...prev.notes, [only]: Array.isArray(data?.notes?.[only]) ? data.notes[only] : [data?.error || '이 채널 글을 쓰지 못했어요. 한 번 더 눌러 주세요.'] } } : prev));
        else setNote(data?.error || '채널 글을 쓰지 못했어요. 한 번 더 눌러 주세요.');
        return;
      }
      const next: SetResult = {
        channels: data.channels || {}, notes: data.notes || {}, tagIdeas: Array.isArray(data.tagIdeas) ? data.tagIdeas : [],
        imageText: Array.isArray(data.imageText) ? data.imageText : [], voices: data.voices || {},
      };
      if (only ? only === 'instagram' : channels.includes('instagram')) genIg.current = format;
      if (only) {
        setRes((prev) => (prev ? { ...prev, channels: { ...prev.channels, [only]: next.channels[only] }, notes: { ...prev.notes, [only]: next.notes[only] || [] }, voices: next.voices } : next));
        composeIds.current[only] = newSnsComposeId();
        delete unsure.current[only];
        setPosted((p) => ({ ...p, [only]: false }));
      } else {
        setRes(next);
        composeIds.current = {};
        unsure.current = {};
        for (const c of channels) composeIds.current[c] = newSnsComposeId();
        setPosted({});
        const first = channels.find((c) => next.channels[c]) ?? channels[0];
        setTab(first);
      }
    } catch {
      if (my === gen.current) setNote('채널 글을 쓰지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      if (my === gen.current) setBusy(null);
    }
  };

  // 열면 바로 쓴다(연결된 채널 + 블로그 · 카카오) — 다시 열 때마다 처음부터
  // 단 같은 글 · 같은 사진인데 올리기 결과를 못 받은 채널이 있으면 그 글과 composeId 를 그대로 둔다(다시 누르면 서버가 같은 글로 대조 · 두 번 올라가지 않음)
  useEffect(() => {
    if (!open) { gen.current += 1; setBusy(null); return; }   // 닫으면 쓰던 글 응답은 버림 → 그 글의 「쓰는 중」도 함께 내린다
    const key = JSON.stringify([message, media.map((m) => m.id)]);
    const unsureNote = '지난번 올리기 결과를 받지 못한 채널이 있어요. 그 채널의 [이 채널에 올리기]를 다시 누르면 같은 글로 확인해요(두 번 올라가지 않아요).';
    if (res && key === openKey.current && Object.keys(unsure.current).length > 0) {
      setNote(unsureNote);
      return;
    }
    if (res && openKey.current && Object.keys(unsure.current).length > 0) {
      parked.current.set(openKey.current, { res, composeIds: { ...composeIds.current }, unsure: { ...unsure.current }, chosen, igFormat, genIg: genIg.current, accountOf, posted });
    }
    openKey.current = key;
    setPosting(null);   // 다른 글의 올리기 응답은 그 글 판에 적힌다(publish settle) · 이 글은 바로 올릴 수 있다
    const back = parked.current.get(key);
    if (back) {
      parked.current.delete(key);
      setBusy(null);
      setRes(back.res); composeIds.current = back.composeIds; unsure.current = back.unsure; genIg.current = back.genIg;
      setChosen(back.chosen); setIgFormat(back.igFormat); setAccountOf(back.accountOf); setPosted(back.posted);
      setTab((Object.keys(back.unsure)[0] as Channel | undefined) ?? null);
      setNote(unsureNote);
      return;
    }
    unsure.current = {};
    composeIds.current = {};   // 새로 쓰는 판 = 앞 글의 composeId 를 남기지 않음(늦게 온 올리기 답이 새 글에 적히지 않게)
    const first = [...connectedHere, ...PASTE];
    const fmt = images.length >= 2 ? 'carousel' : 'single';
    const acc: Partial<Record<Channel, string>> = {};
    for (const c of connectedHere) acc[c] = accounts.find((a) => a.platform === c && a.status === 'active')?.id;
    setChosen(first);
    setIgFormat(fmt);
    setAccountOf(acc);
    setRes(null);
    setTab(null);
    void run(first, fmt);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const fields = tab && res ? res.channels[tab] : undefined;
  const setFields = (c: Channel, f: Fields) => {
    setRes((prev) => (prev ? { ...prev, channels: { ...prev.channels, [c]: f } } : prev));
    composeIds.current[c] = newSnsComposeId();   // 글을 고치면 새 글(같은 누름 두 번 = 한 글)
    delete unsure.current[c];
    setPosted((p) => ({ ...p, [c]: false }));
  };
  const toggle = (c: Channel) => setChosen((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  const saveVoice = async (c: Channel, v: Voice) => {
    if (busy) return;
    try {
      const r = await fetch('/api/sns/voice', { method: 'PATCH', headers: jsonHeaders(), body: JSON.stringify({ voices: { [c]: v === 'haeyo' ? null : v } }) });
      const data = await r.json().catch(() => null);
      if (!r.ok || !data?.success) { toast.error(data?.error || '채널 말투를 저장하지 못했어요.'); return; }
      setRes((prev) => (prev ? { ...prev, voices: data.voices || {} } : prev));
      void run([c], igFormat, c);
    } catch {
      toast.error('채널 말투를 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    }
  };

  const addTag = async (t: string) => {
    setTagBusy(t);
    try {
      const r = await fetch('/api/sns/tag-set', { method: 'PATCH', headers: jsonHeaders(), body: JSON.stringify({ add: [t] }) });
      const data = await r.json().catch(() => null);
      if (!r.ok || !data?.success) { toast.error(data?.error || '자주 쓰는 태그를 저장하지 못했어요.'); return; }
      onTagSetSaved(Array.isArray(data.tags) ? data.tags.map(String) : []);
      setRes((prev) => (prev ? { ...prev, tagIdeas: prev.tagIdeas.filter((x) => x !== t) } : prev));
      toast.success(`#${t} · 자주 쓰는 태그에 넣었어요.`);
    } catch {
      toast.error('자주 쓰는 태그를 저장하지 못했어요.');
    } finally {
      setTagBusy(null);
    }
  };

  const specOf = (c: Channel) => specs.find((s) => s.platform === c)?.capabilities;
  /** 이 채널에 올릴 사진 한 곳(미리보기 · 글자 수 · 서버 대조 · 게시가 같은 목록) — 인스타 = 글을 쓴 형식(한 장 = 첫 사진 하나 · 게시 엔진은 사진 수로 형식을 정한다) */
  const postMediaOf = (c: Channel) => (c === 'instagram' && genIg.current === 'single' && images.length > 0 ? [images[0]] : media);
  const viewOf = (c: Channel, f: Fields) => {
    const cap = specOf(c);
    return cap ? buildSnsCaption({ body: bodyOf(c, f), tags: f.tags || [], aiNotice: postMediaOf(c).some((m) => m.aiNotice) }, cap) : null;
  };

  const publish = async (c: Channel) => {
    const f = res?.channels[c];
    const accountId = accountOf[c];
    if (!f || !accountId || posting) return;
    // 인스타 = 글을 쓴 형식대로 올린다 · 고른 형식이 글을 쓴 형식과 다르면 그 형식으로 다시 쓴 뒤 올린다(안내와 올라가는 사진 수가 같게)
    const ig = c === 'instagram' ? genIg.current : null;
    if (ig && igFormat !== ig) { toast.error(`${igFormat === 'single' ? '한 장' : '여러 장'}으로 바꿨어요. [다시 쓰기]로 그 형식 글을 쓴 뒤 올려 주세요.`); return; }
    if (ig === 'carousel' && images.length < 2) { toast.error('여러 장으로 올리려면 사진이 두 장 이상 있어야 해요. [한 장]으로 다시 써 주세요.'); return; }
    const view = viewOf(c, f);
    if (view && !view.ok) { toast.error(view.placeholderLeft ? '글에 채워야 할 자리가 남아 있어요. [ ] 안을 직접 고쳐 주세요.' : `${labelOf(c)} 글자 수를 ${view.overBy}자 넘었어요.`); return; }
    const mediaIds = postMediaOf(c).map((m) => m.id);
    setPosting(c);
    // 보내기 전에 「결과 모름」으로 둔다 · 확정 답(2xx · 4xx)을 받아야 지운다 → 답을 기다리는 사이 창을 닫았다 열어도 같은 composeId 로 대조(두 번 올라가지 않음)
    unsure.current[c] = true;
    // 답은 이 요청이 보낸 글(그때 composeId · 글을 새로 쓰거나 고치면 새 값)에만 적는다 = 화면의 그 채널 글이면 화면 · 맡겨 둔 판의 글이면 그 판(남은 결과 모름이 없으면 맡긴 판을 비움) · 둘 다 아니면(그 글을 버림) 적지 않음
    const sentId = composeIds.current[c];
    const mine = ++postSeq.current;
    const settle = (done: boolean) => {
      if (composeIds.current[c] === sentId) {
        delete unsure.current[c];
        if (done) setPosted((p) => ({ ...p, [c]: true }));
        return;
      }
      for (const [key, kept] of parked.current) {
        if (kept.composeIds[c] !== sentId) continue;
        delete kept.unsure[c];
        if (done) kept.posted = { ...kept.posted, [c]: true };
        if (!Object.keys(kept.unsure).length) parked.current.delete(key);
        return;
      }
    };
    try {
      const r = await fetch('/api/sns/posts', {
        method: 'POST', headers: jsonHeaders(),
        body: JSON.stringify({
          body: bodyOf(c, f), tags: f.tags || [], mediaIds, accountIds: [accountId],
          composeId: composeIds.current[c], ...(view ? { expected: { [accountId]: view.text } } : {}), publish: { scheduledAt: null },
        }),
      });
      const data = await r.json().catch(() => null);
      if (data && r.status < 500) settle(!!((r.ok && data.success) || data.code === 'COMPOSE_ALREADY_SAVED'));
      if (r.ok && data?.success) {
        toast.success(data.existing ? '이 글은 이미 올렸어요. 기록에서 확인해 주세요.' : `${labelOf(c)}에 올리는 중이에요. 채널에서 확인되면 게시됨으로 바뀝니다.`);
        onPublished();
        return;
      }
      if (data?.code === 'COMPOSE_ALREADY_SAVED') { toast.info('이 글은 이미 저장했어요. 기록에서 확인해 주세요.'); return; }
      toast.error(data?.error || '올리지 못했습니다.');
    } catch {
      toast.error('올리지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      if (postSeq.current === mine) setPosting(null);   // 그 뒤에 누른 올리기가 있으면 그 요청이 내린다
    }
  };

  const copy = async (c: Channel, f: Fields) => {
    try { await navigator.clipboard.writeText(pasteText(c, f)); toast.success('글을 복사했어요. 그 채널 글쓰기 칸에 붙여 넣어 주세요.'); }
    catch { toast.error('복사하지 못했어요. 글을 직접 골라 복사해 주세요.'); }
  };
  const download = () => {
    const ready = images.filter((m) => m.previewUrl);
    if (!ready.length) { toast.error('내려받을 사진이 없어요.'); return; }
    ready.forEach((m, i) => {
      const a = document.createElement('a');
      a.href = m.previewUrl!;
      a.download = `사진-${i + 1}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
  };

  const inputCls = 'w-full rounded-[10px] border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-300';
  const chipCls = (on: boolean) => `h-9 px-3 rounded-[10px] text-[13px] font-medium inline-flex items-center gap-1.5 border transition-colors ${on ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'}`;
  const resultChannels = res ? [...CONNECTED, ...PASTE].filter((c) => res.channels[c] || res.notes[c]?.length) : [];

  return (
    // 바깥을 눌러 닫지 않는다(SnsChannelModal 과 같음 · 닫기는 X)
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 md:p-6 bg-slate-900/40 backdrop-blur-sm">
      <div className="w-full max-w-3xl max-h-[92vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden break-keep">
        {/* 머리 */}
        <div className="flex items-start gap-3 px-5 py-4 border-b border-slate-200">
          <span className="w-10 h-10 rounded-[10px] bg-indigo-600 text-white flex items-center justify-center flex-shrink-0"><Sparkles className="w-5 h-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-slate-900">채널마다 따로 쓰기</p>
            <p className="text-[12px] text-slate-500 mt-0.5">쓴 글 하나로 채널마다 그 채널 말로 따로 써 드려요. 쓴 글에 없는 가격·혜택·링크는 넣지 않아요.</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors" aria-label="닫기"><X className="w-4 h-4" /></button>
        </div>

        {/* 채널 칩 · 인스타그램 형식 · 다시 쓰기 */}
        <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
          {[...connectedHere, ...PASTE].map((c) => (
            <button key={c} type="button" onClick={() => toggle(c)} aria-pressed={chosen.includes(c)} className={chipCls(chosen.includes(c))}>
              {isConnected(c) && <SnsChannelLogo platform={c} size={14} muted={!chosen.includes(c)} />}
              {labelOf(c)}
              {chosen.includes(c) && <Check className="w-3.5 h-3.5" />}
            </button>
          ))}
          {chosen.includes('instagram') && (
            <div className="inline-flex h-9 rounded-[10px] border border-slate-200 bg-slate-50 p-0.5" role="tablist" aria-label="인스타그램 형식">
              {(['single', 'carousel'] as const).map((f) => (
                <button key={f} type="button" role="tab" aria-selected={igFormat === f} onClick={() => setIgFormat(f)}
                  className={`px-3 rounded-[8px] text-[12px] font-semibold ${igFormat === f ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
                  {f === 'single' ? '한 장' : '여러 장'}
                </button>
              ))}
            </div>
          )}
          {chosen.includes('instagram') && igFormat === 'single' && images.length >= 2 && <span className="text-[12px] text-slate-500">한 장은 첫 사진만 올라가요</span>}
          <button type="button" onClick={() => void run(chosen, igFormat)} disabled={!!busy || !chosen.length} className={`${OUI_BTN_OUTLINE} ml-auto`}>
            {busy === 'all' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} 다시 쓰기
          </button>
        </div>

        {/* 작업면 */}
        <div className="relative flex-1 overflow-y-auto px-5 py-4 min-h-[16rem]">
          {busy === 'all' && (
            <div className="absolute inset-0 z-10 bg-white/80 flex flex-col items-center justify-center gap-2 text-[13px] text-slate-600">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
              채널마다 쓰는 중이에요
            </div>
          )}
          {note && (
            <p className="mb-3 flex items-start gap-1.5 rounded-[10px] bg-amber-50 border border-amber-200 px-3 py-2 text-[12px] text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" /> {note}
            </p>
          )}
          {res && res.imageText.length > 0 && (
            <p className="mb-3 text-[11px] text-slate-400"><span className="text-slate-500">사진에서 읽은 글</span> · {res.imageText.join(' · ')}</p>
          )}

          {res && resultChannels.length > 0 && (
            <>
              <div className="flex gap-1 overflow-x-auto border-b border-slate-200 mb-4" role="tablist">
                {resultChannels.map((c) => (
                  <button key={c} type="button" role="tab" aria-selected={tab === c} onClick={() => setTab(c)}
                    className={`shrink-0 px-3 py-2 text-[13px] border-b-2 inline-flex items-center gap-1.5 ${tab === c ? 'font-semibold text-indigo-700 border-indigo-600' : 'font-medium text-slate-500 border-transparent hover:text-slate-800'}`}>
                    {isConnected(c) && <SnsChannelLogo platform={c} size={13} />}
                    {labelOf(c)}
                    {!res.channels[c] && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-label="못 씀" />}
                    {posted[c] && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                  </button>
                ))}
              </div>

              {tab && (
                <div className="space-y-3">
                  {/* 채널 말투 */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12px] text-slate-500">이 채널 말투</span>
                    <div className="inline-flex h-8 rounded-[10px] border border-slate-200 bg-slate-50 p-0.5">
                      {VOICES.map((v) => {
                        const on = (res.voices[tab] ?? 'haeyo') === v.value;
                        return (
                          <button key={v.value} type="button" disabled={!!busy} onClick={() => { if (!on) void saveVoice(tab, v.value); }}
                            className={`px-2.5 rounded-[8px] text-[12px] font-semibold disabled:opacity-60 ${on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                            {v.label}
                          </button>
                        );
                      })}
                    </div>
                    {busy === tab && <span className="inline-flex items-center gap-1 text-[12px] text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> 이 말투로 다시 쓰는 중</span>}
                  </div>

                  {(res.notes[tab] || []).map((n, i) => (
                    <p key={i} className="flex items-start gap-1.5 text-[12px] text-amber-800"><Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" /> {n}</p>
                  ))}

                  {fields && <ChannelFields channel={tab} f={fields} onChange={(f) => setFields(tab, f)} inputCls={inputCls} imageCount={images.length} />}

                  {fields && isConnected(tab) && (() => {
                    const view = viewOf(tab, fields);
                    const mine = accounts.filter((a) => a.platform === tab && a.status === 'active');
                    return (
                      <div className="rounded-[12px] border border-slate-200 bg-slate-50 p-3 space-y-2">
                        {view && (
                          <p className={`text-[12px] ${view.ok ? 'text-slate-500' : 'text-rose-700'}`}>
                            올라갈 글 {view.length.toLocaleString('ko-KR')} / {view.limit.toLocaleString('ko-KR')}자
                            {view.overBy > 0 && ` · ${view.overBy}자 넘었어요`}
                            {view.droppedTags.length > 0 && ` · 태그 ${view.droppedTags.length}개는 채널 상한이라 빠져요`}
                          </p>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                          <select value={accountOf[tab] || ''} onChange={(e) => setAccountOf((p) => ({ ...p, [tab]: e.target.value }))}
                            className="h-9 rounded-[10px] border border-slate-200 bg-white px-3 text-[13px] text-slate-800" aria-label="올릴 계정">
                            {mine.map((a) => <option key={a.id} value={a.id}>{snsAccountName(a, accounts)}</option>)}
                          </select>
                          <button type="button" onClick={() => void publish(tab)} disabled={!!posting || !!busy || posted[tab] || !accountOf[tab]} className={OUI_BTN_PRIMARY}>
                            {posting === tab ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : posted[tab] ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                            {posted[tab] ? '올렸어요' : '이 채널에 올리기'}
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {fields && !isConnected(tab) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button type="button" onClick={() => void copy(tab, fields)} className={`${OUI_BTN_PRIMARY} justify-center`}><Copy className="w-3.5 h-3.5" /> 글 복사</button>
                      <button type="button" onClick={download} disabled={!images.some((m) => m.previewUrl)} className={`${OUI_BTN_OUTLINE} justify-center`}>
                        <Download className="w-3.5 h-3.5" /> 사진 내려받기{images.length ? ` (${images.length})` : ''}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {res && res.tagIdeas.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <p className="text-[12px] text-slate-500 mb-2">이 글에 어울리는 새 태그예요. 누르면 자주 쓰는 태그에 넣어요(글에는 넣지 않아요).</p>
              <div className="flex flex-wrap gap-1.5">
                {res.tagIdeas.map((t) => (
                  <button key={t} type="button" onClick={() => void addTag(t)} disabled={!!tagBusy}
                    className="h-8 px-2.5 rounded-[10px] border border-dashed border-indigo-300 text-[12px] font-medium text-indigo-700 hover:bg-indigo-50 inline-flex items-center gap-1 disabled:opacity-50">
                    {tagBusy === t ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} #{t}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 flex items-center gap-2">
          <p className="text-[11px] text-slate-400 flex-1">블로그 · 카카오 채널 소식은 글을 복사해 그 채널에 붙여 넣어 주세요.</p>
          <button type="button" onClick={onClose} className={OUI_BTN_GHOST}>닫기</button>
        </div>
      </div>
    </div>
  );
}

/** 채널 꼴마다 고치는 칸(서버 꼴 그대로 · 칸 밖 값 0) */
function ChannelFields({ channel, f, onChange, inputCls, imageCount }: { channel: Channel; f: Fields; onChange: (f: Fields) => void; inputCls: string; imageCount: number }) {
  const area = (value: string, set: (v: string) => void, rows: number, label: string) => (
    <textarea value={value} onChange={(e) => set(e.target.value)} rows={rows} aria-label={label} className={`${inputCls} resize-y`} />
  );
  const tags = f.tags?.length ? <p className="text-[12px] text-indigo-700">{f.tags.map((t) => `#${t}`).join(' ')}</p> : null;
  if (channel === 'naver_blog') {
    return (
      <div className="space-y-2">
        <input value={f.title || ''} onChange={(e) => onChange({ ...f, title: e.target.value })} aria-label="제목" className={`${inputCls} font-semibold`} />
        {(f.sections || []).map((s, i) => (
          <div key={i} className="rounded-[12px] border border-slate-200 p-2.5 space-y-1.5">
            <div className="flex items-center gap-2">
              <input value={s.heading} onChange={(e) => onChange({ ...f, sections: (f.sections || []).map((x, j) => (j === i ? { ...x, heading: e.target.value } : x)) })} aria-label={`소제목 ${i + 1}`} className={`${inputCls} font-medium`} />
              {s.photo && s.photo <= imageCount && <span className="shrink-0 text-[11px] text-slate-500">사진 {s.photo}</span>}
            </div>
            {area(s.body, (v) => onChange({ ...f, sections: (f.sections || []).map((x, j) => (j === i ? { ...x, body: v } : x)) }), 3, `본문 ${i + 1}`)}
          </div>
        ))}
        {tags}
      </div>
    );
  }
  if (channel === 'kakao_channel') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {(f.cards || []).map((k, i) => (
          <div key={i} className="rounded-[12px] border border-slate-200 p-2.5 space-y-1.5">
            <p className="text-[11px] text-slate-500">카드 {i + 1}</p>
            {area(k.text, (v) => onChange({ ...f, cards: (f.cards || []).map((x, j) => (j === i ? { ...x, text: v } : x)) }), 3, `카드 ${i + 1}`)}
            {k.link && <p className="text-[11px] text-slate-500 break-all">{k.link}</p>}
          </div>
        ))}
      </div>
    );
  }
  const key = channel === 'instagram' ? 'caption' : 'text';
  return (
    <div className="space-y-2">
      {area(String(f[key] ?? ''), (v) => onChange({ ...f, [key]: v }), 6, '글')}
      {tags}
      {channel === 'instagram' && (f.slides || []).length > 0 && (
        <div>
          <p className="text-[12px] text-slate-500 mb-1.5">장마다 넣을 글(사진 위 글 · 순서대로)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(f.slides || []).map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="shrink-0 w-6 text-[11px] text-slate-400 text-right">{i + 1}</span>
                <input value={s.text} onChange={(e) => onChange({ ...f, slides: (f.slides || []).map((x, j) => (j === i ? { text: e.target.value } : x)) })} aria-label={`${i + 1}장 글`} className={inputCls} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
