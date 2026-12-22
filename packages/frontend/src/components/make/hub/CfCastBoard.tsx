/**
 * ★ C197 출연 판(설계서 docs/2026-12-20-c197-video-multi-cast-design.md) — 영상 스튜디오(여러 명 예시) · 숏츠 CF 가 같이 씀.
 *   useCfPhotos = 상품 사진 목록(올리기 · 자사몰 · 빼기 · 되살리기 · 한 명 영상도 이것 하나)
 *   useCfCast   = 부르는 말 · 짝(서버 /photos/read 가 먼저 채움 · 사람이 고친 짝 = fixed) → 출연 값(cast) · 막는 까닭
 *   CfCastBoard = 사람 줄 + 상품 줄(짝 바꾸기 = 상품의 주인 칩 → 사람 칩 · 두 번 누름)
 *   판정 진실 = 서버(readCfCast · 사진 문) · 화면은 서버 답을 그리기만.
 */
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, ShoppingBag, Sparkles, Users, X } from 'lucide-react';
import { studioFetch, studioPost } from '../../../lib/studio-api';
import {
  cfCallOptions, cfIsCast, cfModelImg, cfReadPhotos, cfResolveCalls, cfReuseJob, cfTempPreview,
  type CfCast, type CfCastForm, type CfModelCard, type CfPairKind, type CfPairOut, type CfPhotoAnswer, type CfPhotoFlag,
} from '../../../lib/video-cf';
import type { PickedMallProduct } from '../../dm/MallProductPickerModal';
import { bgUrl } from './HubCards';
import '../../../styles/make-hub.css';

export type CfPhoto = { tempId: string; preview: string; blob: boolean };
type Notify = { error: (m: string) => void; info: (m: string) => void };
const revoke = (p: CfPhoto) => { if (p.blob && p.preview) URL.revokeObjectURL(p.preview); };

/** 상품 사진 목록(max = 지금 넣을 수 있는 장 수 · 한 장까지면 새 사진이 바꿔 끼움) */
export function useCfPhotos(max: number, notify: Notify) {
  const [photos, setPhotos] = useState<CfPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const live = useRef<CfPhoto[]>([]);
  useEffect(() => () => live.current.forEach(revoke), []);
  const commit = (next: CfPhoto[]) => { live.current.filter((p) => !next.includes(p)).forEach(revoke); live.current = next; setPhotos(next); };
  const addAll = (list: CfPhoto[], swapId?: string) => {
    // ★ R9 한 명 사진 칸 「바꾸기」 = 그 자리에 바꿔 끼움(상한이 2 여도 덧붙이지 않음)
    if (swapId && list.length === 1 && live.current.some((p) => p.tempId === swapId)) { commit(live.current.map((p) => (p.tempId === swapId ? list[0] : p))); return; }
    const all = [...live.current, ...list];
    commit(max <= 1 ? all.slice(-1) : all.slice(0, max));
  };
  // 빼기 · 비우기 = 순번을 올려 그 전에 시작한 올리기 응답을 버린다
  const run = async <T,>(job: () => Promise<T>): Promise<T | null> => {
    const n = ++seq.current;
    setBusy(true);
    const out = await job();
    if (n !== seq.current) return null;
    setBusy(false);
    return out;
  };
  const stop = () => { seq.current++; setBusy(false); };

  /** swapId = 그 사진을 바꿔 끼움(한 명 사진 칸 「바꾸기」) · 없으면 덧붙임 */
  const upload = async (file: File, swapId?: string) => {
    const fd = new FormData();
    fd.append('image', file);
    const r = await run(() => studioFetch('/api/image-studio/upload-product', { method: 'POST', body: fd }));
    if (!r) return;
    if (!r.ok || !r.data?.source?.tempId) { notify.error(r.data?.error || '사진을 올리지 못했어요.'); return; }
    addAll([{ tempId: String(r.data.source.tempId), preview: URL.createObjectURL(file), blob: true }], swapId);
  };
  /** 자사몰 상품 = /ingest-product · 넣은 첫 상품 이름을 돌려준다(상품 이름 칸 채우기) */
  const mall = async (picked: PickedMallProduct[]): Promise<string | null> => {
    const ok = picked.filter((p) => p.imageUrl);
    if (ok.length < picked.length) notify.error(picked.length === 1 ? '이 상품은 사진이 없어요. 다른 상품을 고르거나 사진을 올려 주세요.' : '사진이 없는 상품은 빼고 넣었어요.');
    if (!ok.length) return null;
    const rs = await run(() => Promise.all(ok.map((p) => studioPost('/api/image-studio/ingest-product', { url: p.imageUrl }))));
    if (!rs) return null;
    const got = rs.flatMap((r, i) => (r.ok && r.data?.source?.tempId ? [{ tempId: String(r.data.source.tempId), preview: ok[i].imageUrl!, blob: false, name: ok[i].name }] : []));
    if (got.length < rs.length) notify.error(rs.find((r) => !r.ok)?.data?.error || '상품 사진을 가져오지 못했어요.');
    addAll(got.map(({ tempId, preview, blob }) => ({ tempId, preview, blob })));
    return got[0]?.name ?? null;
  };
  const remove = (tempId: string) => { stop(); commit(live.current.filter((p) => p.tempId !== tempId)); };
  const clear = () => { stop(); commit([]); };
  /**
   * 다시 만들기 = 그 영상의 사진 되살리기(R10 · 보관 기간이 지났으면 비우고 알림) ·
   * ★ Codex 구현 1R #2 — 시작하자마자 옛 사진을 비우고 미리보기까지 다 받을 때까지 busy(옛 사진이 새 대본과 함께 나가지 않게 · 늦은 응답 = 버림)
   */
  const restore = async (jobId: string): Promise<string[] | null> => {
    const n = ++seq.current;
    commit([]);
    setBusy(true);
    const r = await cfReuseJob(jobId);
    if (n !== seq.current) return null;
    if (!r.ok) { setBusy(false); notify.error(r.message); return null; }
    const list = await Promise.all(r.photos.map(async (p) => ({ tempId: p.tempId, preview: await cfTempPreview(p.tempId), blob: true })));
    if (n !== seq.current) { list.forEach(revoke); return null; }
    commit(list);
    setBusy(false);
    if (r.note) notify.info(r.note);
    return list.map((p) => p.tempId);
  };
  /** 사진 식별(순서 포함) = 시안 시도 키를 새로 만드는 기준(★ Codex 구현 1R #6 · 사진만 바꿔 다시 맡겨도 앞 사진의 일이 돌아오지 않게) */
  const key = photos.map((p) => p.tempId).join(',');
  return { photos, busy, key, upload, mall, remove, clear, restore };
}
export type CfPhotos = ReturnType<typeof useCfPhotos>;

export type CfFixed = { tempId: string; model: string | null; kind: CfPairKind };
type ReadOut = { key: string; photos: CfPhotoAnswer[]; pairs: CfPairOut[]; flags: CfPhotoFlag[] } | { key: string; error: string };

/**
 * 출연 값 · 짝(people = 모델 id · 번호 순서) — 출연일 때만 서버에 사진을 읽힌다(같은 사진 = 서버가 지문으로 같은 답 · 0크레딧).
 * cast = 짝이 다 있고 막는 까닭이 없을 때만 · 그 밖 = null(누름 잠금 · 까닭 = blocks).
 */
export function useCfCast(form: CfCastForm | undefined, models: CfModelCard[], people: string[], photos: CfPhoto[]) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [fixed, setFixed] = useState<CfFixed[]>([]);
  const [read, setRead] = useState<ReadOut | null>(null);
  const on = !!form && cfIsCast(people.length, photos.length);
  const ids = photos.map((p) => p.tempId);
  const key = JSON.stringify([ids, people, fixed]);
  useEffect(() => {
    if (!on || !ids.length) return;
    let alive = true;
    void cfReadPhotos(ids, people, fixed).then((r) => { if (alive) setRead(r.ok ? { key, photos: r.photos, pairs: r.pairs, flags: r.flags } : { key, error: r.message }); });
    return () => { alive = false; };
    // key = ids · people · fixed 를 다 담는다
  }, [key, on]);

  const cards = people.map((id) => models.find((m) => m.id === id) ?? null);
  const family = cards.some((m) => m?.minor);
  const calls = form ? cfResolveCalls(form, people, family, chosen) : [];
  const cur = read && read.key === key ? read : null;
  const reading = on && ids.length > 0 && !cur;
  const answers = cur && 'photos' in cur ? cur.photos : [];
  const pairs = cur && 'pairs' in cur ? cur.pairs : [];
  const flags = cur && 'flags' in cur ? cur.flags : [];
  const blocks: string[] = [];
  if (cur && 'error' in cur) blocks.push(cur.error);
  answers.forEach((a, k) => { if (a.block) blocks.push(`상품 ${k + 1} · ${a.block.message}`); });
  flags.filter((f) => f.code === 'CAST_SAME_NOUN').forEach((f) => blocks.push(f.message));
  const products = ids.map((t) => { const p = pairs.find((x) => x.tempId === t); return p ? { owner: p.owner, kind: p.kind } : null; });
  const cast: CfCast | null = on && !reading && !blocks.length && products.every(Boolean) && cards.every(Boolean)
    ? { people: people.map((model, i) => ({ model, call: calls[i] })), products: products as CfCast['products'] }
    : null;

  const setCall = (model: string, call: string) => setChosen((c) => ({ ...c, [model]: call }));
  /**
   * 짝 바꾸기 = 그 사진의 주인 · ★ Codex 구현 1R #4 맞바꿈(§3-11) — 새 주인이 그 칸에 갖고 있던 상품은 이 사진의 앞 주인에게(둘 다 고침으로 고정) ·
   * 같은 사람 같은 칸을 잡은 앞 고침은 지움(새 고침이 이김) · 관련 없는 사람의 짝은 그대로.
   */
  const setPair = (tempId: string, model: string | null, kind: CfPairKind) => setFixed((f) => {
    const target = model === null ? null : people.indexOf(model) + 1;
    const prev = pairs.find((p) => p.tempId === tempId) ?? null;
    const prevModel = prev?.owner ? people[prev.owner - 1] ?? null : null;
    const other = target ? pairs.find((p) => p.tempId !== tempId && p.owner === target && p.kind === kind) ?? null : null;
    const next = f.filter((x) => x.tempId !== tempId && x.tempId !== other?.tempId && !(model !== null && x.model === model && x.kind === kind));
    next.push({ tempId, model, kind });
    if (other) next.push({ tempId: other.tempId, model: prevModel, kind: other.kind });
    return next;
  });
  /** 저장된 출연 되살리기(다시 만들기 · 고치기) = 부르는 말 + 짝(주인 번호 → 모델 id · 사진 순서 = 상품 순서) */
  const load = (c: CfCast | null | undefined, tempIds: string[]) => {
    setChosen(c ? Object.fromEntries(c.people.map((p) => [p.model, p.call])) : {});
    setFixed(c ? c.products.flatMap((p, k) => (tempIds[k] ? [{ tempId: tempIds[k], model: p.owner ? c.people[p.owner - 1]?.model ?? null : null, kind: p.kind }] : [])) : []);
  };
  return { on, cast, calls, family, reading, answers, pairs, flags, blocks, setCall, setPair, load };
}
export type CfCastState = ReturnType<typeof useCfCast>;

/** 확인 창 · 결과에 쓰는 짝 한 줄(예: 아버지 · 외투 / 딸 · 가방 / 다 함께 · 모자) */
export function cfPairLine(form: CfCastForm, cast: CfCast, answers: CfPhotoAnswer[]): string {
  return cast.products.map((p, k) => {
    const who = p.owner ? form.calls[cast.people[p.owner - 1]?.call]?.ko ?? `${p.owner}번` : cast.people.length > 1 ? '다 함께' : '마지막 컷';
    const what = form.kinds[answers[k]?.kind ?? '']?.ko ?? `상품 ${k + 1}`;
    return `${who} · ${what}`;
  }).join(' / ');
}

export function CfCastBoard({ form, models, people, photos, cast, maxPhotos, disabled, onPeople, onMall }: {
  form: CfCastForm; models: CfModelCard[]; people: string[]; photos: CfPhotos; cast: CfCastState;
  maxPhotos: number; disabled?: boolean; onPeople: () => void; onMall: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const card = (id: string) => models.find((m) => m.id === id) ?? null;
  const callKo = (i: number) => form.calls[cast.calls[i]]?.ko ?? '';
  const held = (i: number) => cast.pairs.filter((p) => p.owner === i + 1).map((p) => {
    const k = photos.photos.findIndex((x) => x.tempId === p.tempId);
    return `${p.kind === 'wear' ? '입기' : '들기'} ${k + 1}`;
  });
  const warns = cast.flags.filter((f) => f.code !== 'CAST_SAME_NOUN');
  const lock = disabled || photos.busy;
  // ★ R9 한 명 × 상품 둘 = 같은 판 · 「다 함께」 대신 「마지막 컷에 놓아 둠」
  const many = people.length > 1;
  const sharedKo = many ? '다 함께 · 마지막 컷' : '마지막 컷에 놓아 둠';
  return (
    <div className="mh-cast">
      <div className="mh-chead">
        <b><Users className="w-4 h-4" />{many ? `함께 나오는 사람 ${people.length}명` : '나오는 사람 1명'}</b>
        <span>{many ? '번호 순서대로 마지막 컷에 왼쪽부터 서요' : '입는 상품 하나와 드는 상품 하나까지 넣을 수 있어요'}</span>
        <button type="button" onClick={onPeople} disabled={disabled}>모델 바꾸기</button>
      </div>
      <ul className="mh-cppl">
        {people.map((id, i) => {
          const m = card(id);
          const opts = cfCallOptions(form, id, cast.family);
          const taken = new Set(cast.calls.filter((_, j) => j !== i));
          const mine = held(i);
          return (
            <li key={id}>
              <span className="mh-cno">{i + 1}</span>
              {m ? <img src={cfModelImg(m, 'card')} alt="" /> : <span className="mh-cimg" />}
              <div className="mh-ctx">
                <b>{m?.name ?? '목록에 없는 모델'}</b>
                <select value={cast.calls[i] ?? ''} disabled={disabled || !opts.length} aria-label={`${i + 1}번 모델 부르는 말`} onChange={(e) => cast.setCall(id, e.target.value)}>
                  {opts.map((k) => <option key={k} value={k} disabled={taken.has(k)}>{form.calls[k]?.ko ?? k}</option>)}
                </select>
                <span>{mine.length ? mine.join(' · ') : '상품 없이 나와요'}</span>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mh-chead">
        <b>상품 사진 {photos.photos.length}/{maxPhotos}</b>
        <span>{cast.reading ? '사진을 보고 누가 입고 들지 채우는 중이에요' : 'AI가 누가 입고 들지 먼저 채워요 · 누르면 바꿔요'}</span>
      </div>
      <ul className="mh-cprods">
        {photos.photos.map((p, k) => {
          const a = cast.answers.find((x) => x.tempId === p.tempId) ?? null;
          const pair = cast.pairs.find((x) => x.tempId === p.tempId) ?? null;
          const kind: CfPairKind = a?.wear ? 'wear' : 'hold';
          const owner = pair?.owner ?? null;
          return (
            <li key={p.tempId} className={a?.block ? 'lock' : ''}>
              <span className="mh-th" style={p.preview ? { backgroundImage: bgUrl(p.preview) } : undefined}>{!p.preview && <ImagePlus className="w-4 h-4" />}<i>{k + 1}</i></span>
              <div className="mh-ctx">
                <b>{a?.kind ? form.kinds[a.kind]?.ko ?? '상품' : cast.reading ? '읽는 중' : '상품'}</b>
                {a?.block ? <p className="mh-flag">{a.block.message}</p> : (
                  <button type="button" className="mh-cown" disabled={lock || !pair} aria-expanded={open === p.tempId} onClick={() => setOpen(open === p.tempId ? null : p.tempId)}>
                    {owner && card(people[owner - 1]) ? <img src={cfModelImg(card(people[owner - 1])!, 'card')} alt="" /> : null}
                    {pair ? `${owner ? callKo(owner - 1) : sharedKo} · ${pair.kind === 'wear' ? '입기' : '들기'}` : '짝을 채우는 중'}
                    {pair?.auto && <em><Sparkles className="w-3 h-3" />AI</em>}
                  </button>
                )}
                {open === p.tempId && pair && (
                  <div className="mh-copts" role="group" aria-label={`상품 ${k + 1} 짝 고르기`}>
                    {people.map((id, i) => (
                      <button key={id} type="button" aria-pressed={owner === i + 1} onClick={() => { cast.setPair(p.tempId, id, kind); setOpen(null); }}>
                        {card(id) && <img src={cfModelImg(card(id)!, 'card')} alt="" />}{callKo(i)}
                      </button>
                    ))}
                    <button type="button" aria-pressed={owner === null} onClick={() => { cast.setPair(p.tempId, null, kind); setOpen(null); }}>{sharedKo}</button>
                  </div>
                )}
              </div>
              <button type="button" className="mh-cx" disabled={disabled} onClick={() => { setOpen(null); photos.remove(p.tempId); }} aria-label={`상품 ${k + 1} 빼기`}><X className="w-4 h-4" /></button>
            </li>
          );
        })}
        {photos.photos.length < maxPhotos && (
          <li className="mh-cadd">
            {photos.busy ? <span className="mh-cbusy"><Loader2 className="w-4 h-4 animate-spin" />사진을 넣는 중</span> : (
              <>
                <button type="button" onClick={onMall} disabled={lock}><ShoppingBag className="w-4 h-4" />자사몰에서 고르기</button>
                <button type="button" onClick={() => fileRef.current?.click()} disabled={lock}><ImagePlus className="w-4 h-4" />사진 올리기</button>
              </>
            )}
          </li>
        )}
      </ul>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void photos.upload(f); }} />
      {warns.map((f) => <p key={f.code} className="mh-flag warn">{f.message}</p>)}
      <p className="mh-note2">사람 얼굴이 보이는 착용 사진은 쓸 수 없어요 · 옷만 찍은 사진 · 마네킹 사진은 괜찮아요</p>
    </div>
  );
}
