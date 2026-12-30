/**
 * ★ C197 출연 판(설계서 docs/2026-12-20-c197-video-multi-cast-design.md) — 영상 스튜디오(2명 이상) · 숏츠 CF 가 같이 씀.
 *   useCfPhotos = 상품 사진 목록(올리기 · 자사몰 · 빼기 · 되살리기 · 한 명 영상도 이것 하나)
 *   useCfSolo   = 한 명 · 사진 한 장일 때 쓸 수 있는 사진인지(1227)
 *   useCfCast   = 부르는 말 · 짝(서버 /photos/read · 사진이 놓인 칸 = fixed) → 출연 값(cast) · 막는 까닭
 *   ★ C210 CfCastBoard = 사람 카드마다 상품 사진 칸 하나(입고 · 들고 = 사진이 정함 · 다를 때만 바꾸기) + 「다 함께 놓을 상품」 ·
 *          놓은 사진은 그 칸을 떠나지 않음(옮기기 = 그 사진만) · CfLineup = 마지막 장면에 서는 순서
 *   ★ C214 올린 사진 = 바로 「상품만 남기기」(cfPreparePhoto · 원래 사진으로 되돌림 CfTidyNote) · 로고가 작게 찍혔으면 로고 사진 칸(CfLogoSlot · 상품 하나인 영상만)
 *   판정 진실 = 서버(readCfCast · 사진 문) · 화면은 서버 답을 그리기만.
 */
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Plus, ShoppingBag, Sparkles, Users } from 'lucide-react';
import { studioFetch, studioPost } from '../../../lib/studio-api';
import {
  cfCallOptions, cfIsCast, cfModelImg, cfPreparePhoto, cfReadPhotos, cfResolveCalls, cfReuseJob, cfTempPreview,
  type CfCast, type CfCastForm, type CfLogoRead, type CfModelCard, type CfPairKind, type CfPairOut, type CfPhotoAnswer, type CfPhotoFlag,
} from '../../../lib/video-cf';
import type { PickedMallProduct } from '../../dm/MallProductPickerModal';
import { bgUrl } from './HubCards';
import '../../../styles/make-hub.css';

/** ★ C210 slot = 놓인 칸(모델 id · null = 다 함께 · 없음 = 아직 = 서버가 빈 칸에 놓음) · kind = 「바꾸기」를 누른 사진만(없음 = 사진 종류가 정함) */
type Pic = { tempId: string; preview: string; blob: boolean };
export type CfPhoto = Pic & {
  slot?: string | null; kind?: CfPairKind;
  /** ★ C214 raw = 상품만 남기기 전 사진(되돌리기) · logo = 사진에서 읽은 로고(sharp 거짓 = 작게 찍힘 · null = 없음 · 못 읽음) · given = 따로 준 로고 사진 */
  raw?: Pic; logo?: CfLogoRead | null; given?: Pic;
};
/** 넣는 자리 = swapId 그 사진을 바꿔 끼움(한 명 사진 칸 「바꾸기」) · slot 그 칸에 */
type AddAt = { swapId?: string; slot?: string | null };
type Notify = { error: (m: string) => void; info: (m: string) => void };
const revokePic = (p?: Pic) => { if (p?.blob && p.preview) URL.revokeObjectURL(p.preview); };
const revoke = (p: CfPhoto) => [p, p.raw, p.given].forEach(revokePic);
/** ★ C214 넣은 사진 → 영상에 쓸 사진(상품만 남았으면 바꿔 끼우고 원래 사진을 들고 있음 · 실패 = 그대로) */
async function prepared(p: Pic): Promise<CfPhoto> {
  const out = await cfPreparePhoto(p.tempId);
  if (!out) return { ...p, logo: null };
  const preview = out.changed ? await cfTempPreview(out.tempId) : '';
  return preview ? { tempId: out.tempId, preview, blob: true, raw: p, logo: out.logo } : { ...p, logo: out.changed ? null : out.logo };
}

/** 상품 사진 목록(max = 지금 넣을 수 있는 장 수 · 한 장까지면 새 사진이 바꿔 끼움) */
export function useCfPhotos(max: number, notify: Notify) {
  const [photos, setPhotos] = useState<CfPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const live = useRef<CfPhoto[]>([]);
  const cap = useRef(max);   // 넣는 때의 장 수(올리기 · 되살리기를 기다리는 사이 한 사람 · 상품 CF 로 옮겨 가면 그 화면의 장 수)
  cap.current = max;
  useEffect(() => () => live.current.forEach(revoke), []);
  const commitSame = (next: CfPhoto[]) => { live.current = next; setPhotos(next); };   // 같은 사진 · 칸만 바뀜(미리보기 주소를 풀지 않음)
  const commit = (next: CfPhoto[]) => { live.current.filter((p) => !next.some((n) => n.tempId === p.tempId)).forEach(revoke); commitSame(next); };
  const addAll = (list: CfPhoto[], { swapId, slot }: AddAt = {}) => {
    if (slot !== undefined) list = list.map((p) => ({ ...p, slot }));
    // ★ R9 한 명 사진 칸 「바꾸기」 = 그 자리에 바꿔 끼움(상한이 2 여도 덧붙이지 않음)
    if (swapId && list.length === 1 && live.current.some((p) => p.tempId === swapId)) { commit(live.current.map((p) => (p.tempId === swapId ? list[0] : p))); return; }
    const all = [...live.current, ...list];
    commit(cap.current <= 1 ? all.slice(-1) : all.slice(0, cap.current));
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

  const upload = async (file: File, at?: AddAt) => {
    const fd = new FormData();
    fd.append('image', file);
    const r = await run(async () => {
      const up = await studioFetch('/api/image-studio/upload-product', { method: 'POST', body: fd });
      return up.ok && up.data?.source?.tempId ? { photo: await prepared({ tempId: String(up.data.source.tempId), preview: URL.createObjectURL(file), blob: true }) } : { error: String(up.data?.error || '사진을 올리지 못했어요.') };
    });
    if (!r) return;
    if ('error' in r) { notify.error(r.error ?? ''); return; }
    addAll([r.photo], at);
  };
  /** 자사몰 상품 = /ingest-product · 넣은 첫 상품 이름을 돌려준다(상품 이름 칸 채우기) */
  const mall = async (picked: PickedMallProduct[], at?: AddAt): Promise<string | null> => {
    const ok = picked.filter((p) => p.imageUrl);
    if (ok.length < picked.length) notify.error(picked.length === 1 ? '이 상품은 사진이 없어요. 다른 상품을 고르거나 사진을 올려 주세요.' : '사진이 없는 상품은 빼고 넣었어요.');
    if (!ok.length) return null;
    const rs = await run(() => Promise.all(ok.map(async (p) => {
      const r = await studioPost('/api/image-studio/ingest-product', { url: p.imageUrl });
      return r.ok && r.data?.source?.tempId ? { name: p.name, photo: await prepared({ tempId: String(r.data.source.tempId), preview: p.imageUrl!, blob: false }) } : { error: String(r.data?.error || '상품 사진을 가져오지 못했어요.') };
    })));
    if (!rs) return null;
    const got = rs.flatMap((r) => ('photo' in r && r.photo ? [r] : []));
    const lost = rs.find((r) => 'error' in r);
    if (lost && 'error' in lost) notify.error(lost.error ?? '');
    addAll(got.map((g) => g.photo!), at);
    return got[0]?.name ?? null;
  };
  const remove = (tempId: string) => { stop(); commit(live.current.filter((p) => p.tempId !== tempId)); };
  /** ★ C214 상품만 남긴 사진 → 원래 사진(칸 · 종류 · 로고 사진은 그대로) */
  const toRaw = (tempId: string) => {
    const p = live.current.find((x) => x.tempId === tempId);
    if (!p?.raw || busy) return;
    revokePic(p);
    commitSame(live.current.map((x) => (x === p ? { ...p, ...p.raw!, raw: undefined } : x)));
  };
  /** ★ C214 로고 사진 넣기(file 없음 = 저장된 회사 로고) · 넣는 자리에서 접수와 같은 문을 지남(다른 로고 · 흐린 로고 = 까닭) */
  const giveLogo = async (tempId: string, file: File | null) => {
    const r = await run(async () => {
      let logoTempId: string | undefined;
      if (file) {
        const fd = new FormData();
        fd.append('image', file);
        const up = await studioFetch('/api/image-studio/upload-product', { method: 'POST', body: fd });
        if (!up.ok || !up.data?.source?.tempId) return { error: String(up.data?.error || '사진을 올리지 못했어요.') };
        logoTempId = String(up.data.source.tempId);
      }
      const g = await studioPost('/api/video-cf/photos/logo', { productTempId: tempId, ...(logoTempId ? { logoTempId } : {}) });
      if (!g.ok || !g.data?.logoTempId) return { error: String(g.data?.error || '로고 사진을 확인하지 못했어요.') };
      const id = String(g.data.logoTempId);
      return { pic: file ? { tempId: id, preview: URL.createObjectURL(file), blob: true } : { tempId: id, preview: await cfTempPreview(id), blob: true } };
    });
    if (!r) return;
    if ('error' in r) { notify.error(r.error ?? ''); return; }
    setLogo(tempId, r.pic);
  };
  const setLogo = (tempId: string, given?: Pic) => commitSame(live.current.map((x) => { if (x.tempId !== tempId) return x; revokePic(x.given); return { ...x, given }; }));
  /** 한 장만 남김(여러 명 → 한 사람 예시 · 그 모델 칸의 사진 먼저 · 새 사진을 다시 넣지 않게) */
  const keepOne = (model: string) => { stop(); const one = live.current.find((p) => p.slot === model) ?? live.current[0]; commit(one ? [one] : []); };
  /** ★ C210 놓인 칸 · 종류 고침(그 사진만 · 다른 사진은 움직이지 않음) */
  const patch = (list: Array<{ tempId: string } & Pick<CfPhoto, 'slot' | 'kind'>>) => commitSame(live.current.map((p) => ({ ...p, ...list.find((x) => x.tempId === p.tempId) })));
  /**
   * 다시 만들기 = 그 영상의 사진 · 짝(c = 그 영상의 출연) 되살리기(R10 · 보관 기간이 지났으면 비우고 알림) ·
   * ★ Codex 구현 1R #2 — 시작하자마자 옛 사진을 비우고 미리보기까지 다 받을 때까지 busy(옛 사진이 새 대본과 함께 나가지 않게 · 늦은 응답 = 버림)
   */
  const restore = async (jobId: string, c?: CfCast | null): Promise<boolean> => {
    const n = ++seq.current;
    commit([]);
    setBusy(true);
    const r = await cfReuseJob(jobId);
    if (n !== seq.current) return false;
    if (!r.ok) { setBusy(false); notify.error(r.message); return false; }
    const list = await Promise.all(r.photos.map(async (p, k): Promise<CfPhoto> => {
      const q = c?.products[k];   // 저장된 짝(주인 번호 → 모델 id · 사진 순서 = 상품 순서)
      return { tempId: p.tempId, preview: await cfTempPreview(p.tempId), blob: true, logo: r.brief?.marks?.[k] ?? null, ...(q ? { slot: q.owner ? c!.people[q.owner - 1]?.model ?? null : null, kind: q.kind } : {}) };
    }));
    // ★ C214 로고 사진(상품 하나인 영상) = 그대로 되살림
    if (r.logo && list.length === 1) list[0].given = { tempId: r.logo, preview: await cfTempPreview(r.logo), blob: true };
    if (n !== seq.current) { list.forEach(revoke); return false; }
    const over = cap.current <= 1 ? list.splice(1) : [];
    over.forEach(revoke);
    commit(list);
    setBusy(false);
    if (r.note) notify.info(r.note);
    return true;
  };
  /** 사진 식별(순서 포함) = 시안 시도 키를 새로 만드는 기준(★ Codex 구현 1R #6 · 사진만 바꿔 다시 맡겨도 앞 사진의 일이 돌아오지 않게) */
  const key = photos.map((p) => (p.given ? `${p.tempId}+${p.given.tempId}` : p.tempId)).join(',');
  return { photos, busy, key, upload, mall, remove, keepOne, patch, restore, toRaw, giveLogo, dropLogo: (tempId: string) => setLogo(tempId) };
}
export type CfPhotos = ReturnType<typeof useCfPhotos>;

/** ★ C214 「상품만 남겼어요 · 원래 사진으로」(캡처에서 상품만 남긴 사진에만 보임) */
export function CfTidyNote({ photo, photos, disabled }: { photo: CfPhoto; photos: CfPhotos; disabled?: boolean }) {
  if (!photo.raw) return null;
  return <p className="mh-tidy"><Sparkles className="w-3 h-3" />상품만 남겼어요<button type="button" disabled={disabled || photos.busy} onClick={() => photos.toRaw(photo.tempId)}>원래 사진으로</button></p>;
}
/** ★ C214 로고 사진 칸 = 사진 속 로고가 작게 찍혔을 때만(선택) · 이미 넣었으면 그 그림 */
export function CfLogoSlot({ photo, photos, disabled }: { photo: CfPhoto; photos: CfPhotos; disabled?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  if (!photo.given && (!photo.logo || photo.logo.sharp)) return null;
  const lock = disabled || photos.busy;
  return (
    <div className="mh-vphoto mh-vlogo">
      <span className="mh-th" style={photo.given?.preview ? { backgroundImage: bgUrl(photo.given.preview) } : undefined}>{!photo.given && (photos.busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />)}</span>
      <div className="mh-ptx">
        <b>{photo.given ? '로고 사진을 넣었어요' : '로고가 작게 찍혔어요'}</b>
        <span>{photo.given ? '이 로고를 보고 또렷하게 그려요' : '로고가 크게 나온 사진을 더 넣으면 또렷해져요 · 안 넣어도 만들 수 있어요'}</span>
      </div>
      <div className="mh-pbt">
        {photo.given
          ? <button type="button" disabled={lock} onClick={() => photos.dropLogo(photo.tempId)}>빼기</button>
          : (
            <>
              <button type="button" disabled={lock} onClick={() => fileRef.current?.click()}><ImagePlus className="w-4 h-4" />로고 사진 올리기</button>
              <button type="button" disabled={lock} onClick={() => void photos.giveLogo(photo.tempId, null)}>저장된 회사 로고</button>
            </>
          )}
      </div>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void photos.giveLogo(photo.tempId, f); }} />
    </div>
  );
}

/**
 * ★ 1227 한 명 영상의 사진 한 장 = 올리면 바로 서버에 읽혀 쓸 수 있는지 알림(옛: 대본까지 쓰고 초안을 누를 때 처음 읽어 그때 막힘 · 출연 = useCfCast 가 같은 일).
 * reading = 읽는 중 · block = 쓸 수 없는 까닭(둘 다 만들기 잠금 · why) · 요청 자체가 실패 = 잠그지 않음(진실 = 접수 문)
 */
export function useCfSolo(photo: CfPhoto | null, model: string | undefined) {
  const [read, setRead] = useState<{ key: string; block: string } | null>(null);
  const id = photo?.tempId ?? '';
  const key = `${id}|${model ?? ''}`;
  useEffect(() => {
    if (!id) return;
    let alive = true;
    void cfReadPhotos([id], model ? [model] : [], []).then((r) => { if (alive) setRead({ key, block: r.ok ? r.photos[0]?.block?.message ?? '' : '' }); });
    return () => { alive = false; };
    // key = id · model
  }, [key]);
  const cur = read?.key === key ? read : null;
  const reading = !!id && !cur;
  const block = (id && cur?.block) || '';
  return { reading, block, why: reading ? '올린 사진을 확인하는 중이에요' : block };
}

type ReadOut = { key: string; people: string[]; photos: CfPhotoAnswer[]; pairs: CfPairOut[]; flags: CfPhotoFlag[] } | { key: string; error: string };
/** 만들기를 잠그는 깃발(그 밖 = 알림만) */
const LOCK_FLAGS = ['CAST_SAME_NOUN', 'CAST_PERSON_FULL'];

/**
 * 출연 값 · 짝(people = 모델 id · 번호 순서) — 출연일 때만 서버에 사진을 읽힌다(같은 사진 = 서버가 지문으로 같은 답 · 0크레딧).
 * cast = 짝이 다 있고 막는 까닭이 없을 때만 · 그 밖 = null(누름 잠금 · 까닭 = blocks).
 */
export function useCfCast(form: CfCastForm | undefined, models: CfModelCard[], people: string[], photos: CfPhoto[]) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [read, setRead] = useState<ReadOut | null>(null);
  const on = !!form && cfIsCast(people.length, photos.length);
  const ids = photos.map((p) => p.tempId);
  /** 놓은 칸이 지금 있음(그 모델을 뺐으면 = 아직 안 놓은 사진 · 바꾼 종류도 그 칸의 것이라 함께 풀림 · Codex 구현 1R #1) */
  const housed = (p: CfPhoto): p is CfPhoto & { slot: string | null } => p.slot === null || (!!p.slot && people.includes(p.slot));
  const fixed = photos.flatMap((p) => (housed(p) ? [{ tempId: p.tempId, model: p.slot, ...(p.kind ? { kind: p.kind } : {}) }] : []));
  const key = JSON.stringify([ids, people, fixed]);
  useEffect(() => {
    if (!on || !ids.length) return;
    let alive = true;
    void cfReadPhotos(ids, people, fixed).then((r) => { if (alive) setRead(r.ok ? { key, people, photos: r.photos, pairs: r.pairs, flags: r.flags } : { key, error: r.message }); });
    return () => { alive = false; };
    // key = ids · people · fixed 를 다 담는다
  }, [key, on]);

  const cards = people.map((id) => models.find((m) => m.id === id) ?? null);
  const family = cards.some((m) => m?.minor);
  const calls = form ? cfResolveCalls(form, people, family, chosen) : [];
  const cur = read && read.key === key ? read : null;
  const reading = on && ids.length > 0 && !cur;
  // 읽는 동안 = 앞 답으로 그린다(그 사진이 아직 있을 때만 · 보내는 값은 cur 만)
  const last = read && 'photos' in read ? read : null;
  const answers = last ? last.photos.filter((a) => ids.includes(a.tempId)) : [];
  const pairs = cur && 'pairs' in cur ? cur.pairs : [];
  const flags = cur && 'flags' in cur ? cur.flags : [];
  /** 사진이 보이는 칸(모델 id · null = 다 함께 · undefined = 아직 자리를 못 정함) = 놓은 칸 → 서버 짝 */
  const slotOf = (p: CfPhoto): string | null | undefined => {
    if (housed(p)) return p.slot;
    const q = last?.pairs.find((x) => x.tempId === p.tempId);
    const m = q && (q.owner ? last!.people[q.owner - 1] : null);
    return m && !people.includes(m) ? undefined : m;
  };
  /** 입기 · 들기 = 보내는 짝과 같은 값(읽는 동안 = 그 칸에서 바꾼 종류 → 사진 종류) */
  const kindOf = (p: CfPhoto): CfPairKind | null => {
    const a = answers.find((x) => x.tempId === p.tempId);
    return pairs.find((x) => x.tempId === p.tempId)?.kind ?? (housed(p) ? p.kind : undefined) ?? (a ? (a.wear ? 'wear' : 'hold') : null);
  };
  const slotKo = (slot: string | null | undefined) => (slot ? form?.calls[calls[people.indexOf(slot)]]?.ko ?? '' : slot === null ? '다 함께' : '');
  const blocks: string[] = [];
  if (cur && 'error' in cur) blocks.push(cur.error);
  if (cur && 'photos' in cur) cur.photos.forEach((a) => { const p = photos.find((x) => x.tempId === a.tempId); if (a.block && p) blocks.push(`${[slotKo(slotOf(p)), '상품'].filter(Boolean).join(' ')} · ${a.block.message}`); });
  flags.filter((f) => LOCK_FLAGS.includes(f.code)).forEach((f) => blocks.push(f.message));
  const products = ids.map((t) => { const p = pairs.find((x) => x.tempId === t); return p ? { owner: p.owner, kind: p.kind } : null; });
  const cast: CfCast | null = on && !reading && !blocks.length && products.every(Boolean) && cards.every(Boolean)
    ? { people: people.map((model, i) => ({ model, call: calls[i] })), products: products as CfCast['products'] }
    : null;

  const setCall = (model: string, call: string) => setChosen((c) => ({ ...c, [model]: call }));
  /** 자동으로 놓인 사진을 지금 보이는 칸에 붙인다(사람이 다른 사진을 넣거나 옮길 때 그 사진까지 움직이지 않게) */
  const pins = () => photos.flatMap((p) => { const slot = slotOf(p); return housed(p) || slot === undefined ? [] : [{ tempId: p.tempId, slot, kind: undefined }]; });
  /** 저장된 부르는 말 되살리기(다시 만들기 · 고치기 · 짝 = 사진과 함께 useCfPhotos.restore) */
  const load = (c: CfCast | null | undefined) => setChosen(c ? Object.fromEntries(c.people.map((p) => [p.model, p.call])) : {});
  return { on, cast, calls, family, reading, answers, pairs, flags, blocks, slotOf, kindOf, setCall, pins, load };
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

/** ★ C210 마지막 장면에 서는 순서(번호 순서 = 왼쪽부터 · 전신 = 두 칸 그림의 왼쪽 칸 · thumbs = 그 사람 상품) */
export function CfLineup({ form, models, people, shared, note }: {
  form: CfCastForm; models: CfModelCard[]; people: Array<{ model: string; call: string; thumbs?: string[] }>; shared?: string[]; note?: string;
}) {
  return (
    <div className="mh-vpv mh-lineup">
      <h4>마지막 장면에 서는 순서</h4>
      <p>{note ?? '왼쪽부터 번호 순서대로 서요'}</p>
      <ol>
        {people.map((p, i) => {
          const m = models.find((x) => x.id === p.model);
          return (
            <li key={p.model}>
              <span className="mh-lbody">{m && <img src={cfModelImg(m, 'view')} alt={m.name} />}<i>{i + 1}</i></span>
              <b>{form.calls[p.call]?.ko ?? m?.name}</b>
              {p.thumbs && <span className="mh-lth">{p.thumbs.length ? p.thumbs.map((t, k) => <em key={k} style={t ? { backgroundImage: bgUrl(t) } : undefined} />) : <small>상품 없이</small>}</span>}
            </li>
          );
        })}
      </ol>
      {!!shared?.length && <div className="mh-lsh"><span className="mh-lth">{shared.map((t, k) => <em key={k} style={t ? { backgroundImage: bgUrl(t) } : undefined} />)}</span><small>다 함께 · 앞에 놓여요</small></div>}
    </div>
  );
}

/** 입고 · 신고 · 쓰고 · 메고(종류마다 우리말) */
const WEAR_KO: Record<string, string> = { shoes: '신고', hat: '쓰고', bag: '메고' };
/** 입을 수 없는 종류 = 바꾸기 없음 */
const HOLD_ONLY = ['cosmetic', 'food', 'liquor'];

export function CfCastBoard({ form, models, people, photos, cast, maxPhotos, disabled, onPeople, onMall }: {
  form: CfCastForm; models: CfModelCard[]; people: string[]; photos: CfPhotos; cast: CfCastState;
  maxPhotos: number; disabled?: boolean; onPeople: () => void;
  /** 자사몰에서 고르기(slot = 넣을 칸 · max = 그 칸에 더 넣을 수 있는 수) */
  onMall: (slot: string | null, max: number) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [at, setAt] = useState<string | null>(null);      // 지금 사진을 넣는 칸
  const [moving, setMoving] = useState<string | null>(null);   // 옮길 곳을 고르는 사진
  const card = (id: string) => models.find((m) => m.id === id) ?? null;
  const callKo = (i: number) => form.calls[cast.calls[i]]?.ko ?? '';
  const lock = disabled || photos.busy;
  const left = maxPhotos - photos.photos.length;
  const perPerson = form.limits.perPerson.wear + form.limits.perPerson.hold;
  const many = people.length > 1;
  const inSlot = (slot: string | null | undefined) => photos.photos.filter((p) => cast.slotOf(p) === slot);
  const warns = cast.flags.filter((f) => !LOCK_FLAGS.includes(f.code));
  const change = (tempId: string, to: Pick<CfPhoto, 'slot' | 'kind'>) => {
    setMoving(null);
    photos.patch([...cast.pins().filter((x) => x.tempId !== tempId), { tempId, ...to }]);
  };
  const start = (slot: string | null) => { setAt(slot); setMoving(null); photos.patch(cast.pins()); };

  const item = (p: CfPhoto, slot: string | null | undefined) => {
    const a = cast.answers.find((x) => x.tempId === p.tempId) ?? null;
    const pair = cast.pairs.find((x) => x.tempId === p.tempId) ?? null;
    const kind = cast.kindOf(p);
    const name = a?.kind ? form.kinds[a.kind]?.ko ?? '상품' : '상품';
    const wearKo = WEAR_KO[a?.kind ?? ''] ?? '입고';
    const why = a?.block?.message ?? cast.flags.find((f) => LOCK_FLAGS.includes(f.code) && f.tempIds.includes(p.tempId))?.message ?? '';
    return (
      <div key={p.tempId} className={`mh-citem${why ? ' lock' : ''}`}>
        <span className="mh-th" style={p.preview ? { backgroundImage: bgUrl(p.preview) } : undefined}>{!p.preview && <ImagePlus className="w-4 h-4" />}</span>
        <div className="mh-ctx">
          <b>{a ? name : '사진 읽는 중'}{pair?.auto && <em><Sparkles className="w-3 h-3" />AI가 놓음</em>}</b>
          {!a?.block && slot !== undefined && a && <span>{slot === null ? '마지막 장면에 함께 놓여요' : `${kind === 'wear' ? wearKo : '들고'} 나와요`}</span>}
          {why && <p className="mh-flag">{why}</p>}
          <CfTidyNote photo={p} photos={photos} disabled={disabled} />
          <div className="mh-cact">
            {slot && a && !a.block && !HOLD_ONLY.includes(a.kind ?? '') && (
              <button type="button" disabled={lock} onClick={() => change(p.tempId, { slot, kind: kind === 'wear' ? 'hold' : 'wear' })}>{kind === 'wear' ? '들고 나오게' : `${wearKo} 나오게`}</button>
            )}
            <button type="button" disabled={lock} aria-expanded={moving === p.tempId} onClick={() => setMoving(moving === p.tempId ? null : p.tempId)}>옮기기</button>
            <button type="button" disabled={lock} onClick={() => { setMoving(null); photos.remove(p.tempId); }} aria-label={`${name} 빼기`}>빼기</button>
          </div>
          {moving === p.tempId && (
            <div className="mh-copts" role="group" aria-label={`${name} 옮길 곳`}>
              {people.map((id, i) => (id === slot ? null : (
                <button key={id} type="button" disabled={lock} onClick={() => change(p.tempId, { slot: id })}>{card(id) && <img src={cfModelImg(card(id)!, 'card')} alt="" />}{callKo(i)}</button>
              )))}
              {slot !== null && <button type="button" disabled={lock} className="txt" onClick={() => change(p.tempId, { slot: null })}>{many ? '다 함께' : '마지막 장면에 놓기'}</button>}
            </div>
          )}
        </div>
      </div>
    );
  };
  /** 사진 넣는 단추(그 칸이 찼거나 합쳐 다 넣었으면 없음) */
  const add = (slot: string | null, held: number) => {
    const room = Math.min(left, slot ? perPerson - held : left);
    if (photos.busy && at === slot) return <span className="mh-cbusy"><Loader2 className="w-4 h-4 animate-spin" />사진을 넣는 중</span>;
    if (room <= 0) return null;
    return (
      <div className="mh-cadd">
        <button type="button" disabled={lock} onClick={() => { start(slot); fileRef.current?.click(); }}>{held ? <Plus className="w-4 h-4" /> : <ImagePlus className="w-4 h-4" />}{held ? '하나 더 올리기' : '사진 올리기'}</button>
        <button type="button" disabled={lock} onClick={() => { start(slot); onMall(slot, room); }}><ShoppingBag className="w-4 h-4" />자사몰</button>
      </div>
    );
  };
  const homeless = inSlot(undefined);
  const together = inSlot(null);
  return (
    <div className="mh-cast">
      <div className="mh-chead">
        <b><Users className="w-4 h-4" />{many ? '모델마다 상품 넣기' : '상품 넣기'}</b>
        <span>{cast.reading ? '사진을 보고 입을지 들지 정하는 중이에요' : '사진을 올리면 입을지 들지 AI가 정해요 · 다르면 바꿀 수 있어요'}</span>
        <small>상품 사진 {photos.photos.length}/{maxPhotos}</small>
        <button type="button" onClick={onPeople} disabled={disabled}>모델 바꾸기</button>
      </div>
      <ul className="mh-cppl">
        {people.map((id, i) => {
          const m = card(id);
          const opts = cfCallOptions(form, id, cast.family);
          const taken = new Set(cast.calls.filter((_, j) => j !== i));
          const mine = inSlot(id);
          return (
            <li key={id}>
              <div className="mh-cwho">
                <span className="mh-cface">{m ? <img src={cfModelImg(m, 'card')} alt="" /> : <span className="mh-cimg" />}<i>{i + 1}</i></span>
                <div className="mh-ctx"><b>{m?.name ?? '목록에 없는 모델'}</b><span>{mine.length ? `상품 ${mine.length}개` : '상품 없이 나와요'}</span></div>
                <select value={cast.calls[i] ?? ''} disabled={disabled || !opts.length} aria-label={`${i + 1}번 모델 부르는 말`} onChange={(e) => cast.setCall(id, e.target.value)}>
                  {opts.map((k) => <option key={k} value={k} disabled={taken.has(k)}>{form.calls[k]?.ko ?? k}</option>)}
                </select>
              </div>
              {mine.map((p) => item(p, id))}
              {add(id, mine.length)}
            </li>
          );
        })}
      </ul>
      {homeless.length > 0 && <div className="mh-cshare"><div className="mh-ctx"><b>{cast.reading ? '어느 모델의 상품인지 찾는 중' : '자리를 정하지 못한 사진'}</b></div>{homeless.map((p) => item(p, undefined))}</div>}
      {(together.length > 0 || left > 0 || (photos.busy && at === null)) && (
        <div className="mh-cshare">
          <div className="mh-ctx"><b>{many ? '다 함께 놓을 상품' : '마지막 장면에 놓을 상품'}</b><span>있으면 · 화장품 · 음식처럼 {many ? '한 개를 같이 보여 줄 때' : '손에 들지 않고 보여 줄 때'} 써요</span></div>
          {together.map((p) => item(p, null))}
          {add(null, together.length)}
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void photos.upload(f, { slot: at }); }} />
      {warns.map((f) => <p key={f.code} className="mh-flag warn">{f.message}</p>)}
      <p className="mh-note2">사람 얼굴이 보이는 착용 사진은 쓸 수 없어요 · 옷만 찍은 사진 · 마네킹 사진은 괜찮아요</p>
    </div>
  );
}
