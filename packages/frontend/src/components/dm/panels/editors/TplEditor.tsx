import { useEffect, useState } from 'react';
import { lookImagePatch, type TplProps } from '../../../../utils/dm-section-defaults';
import { Field, TextInput, TextArea, Select, ImageUploader } from '../FormControls';
import type { EditorProps } from '../SectionPropsEditor';
import { renderTpl, type TplFieldRow } from '../../tpl-api';

// ★ 1206 §26-4 템플릿 블록 칸 표 — 칸 목록 = 서버 블록 칸 표(TPL_BLOCK_FIELDS) · 목록 칸(상품 · 경품 · 사진 묶음)은 만들기 재료가 채운다
export default function TplEditor({ props, onUpdate }: EditorProps<TplProps>) {
  const [rows, setRows] = useState<TplFieldRow[] | null>(null);
  const fields = props.fields || {};
  const look = fields.look ? String(fields.look) : '';   // ★ 1230 C220 첫 장면이면 그 장면의 칸만
  useEffect(() => {
    let live = true;
    renderTpl({ block: props.block, fields: look ? { look } : {} }).then((r) => { if (live) setRows(r.fields); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [props.block, look]);
  const val = (id: string) => (fields[id] === undefined || fields[id] === null ? '' : String(fields[id]));
  // 바꾼 칸만 보낸다(합치기 = patchSectionProps)
  const set = (id: string, v: string) => {
    if (!look || id !== 'image') { onUpdate({ fields: { [id]: v } }); return; }
    const next = lookImagePatch(props, v);
    onUpdate({ fields: next.fields, palette: next.palette });
  };
  const items = look && Array.isArray(fields.items) ? (fields.items as Array<Record<string, unknown>>) : [];
  const setItem = (at: number, patch: Record<string, unknown>) => onUpdate({ fields: { items: items.map((_, j) => (j === at ? patch : {})) } });
  const itemText = (x: Record<string, unknown>, k: string) => (x[k] === undefined || x[k] === null ? '' : String(x[k]));
  // 사진을 바꾸면 옛 사진에서 잰 색과 메일용 그림을 버린다(색 고르기 단추는 새 사진의 가운데를 그대로 보인다 = dm-template-looks.ts colors)
  const swapPhoto = (at: number, url: string) => setItem(at, { image: url, still: undefined, scrim: true, color: undefined, chip: undefined });
  return (
    <>
      <Field label="글자 단계" hint="50대 이상 = 본문 17px 이상 · 움직임 적게">
        <Select value={props.age || 'base'} onChange={(v) => onUpdate({ age: v })} options={[{ value: 'base', label: '기본' }, { value: 'senior', label: '50대 이상(크게)' }]} />
      </Field>
      {rows === null && <div style={{ fontSize: 12, color: 'var(--dm-neutral-500)' }}>칸을 불러오는 중이에요</div>}
      {rows?.map((r) => (
        <Field key={r.id} label={r.label} hint={r.human ? '고객사가 준 값만 넣어요' : undefined}>
          {r.kind === 'image'
            ? <ImageUploader value={val(r.id)} onChange={(v: string) => set(r.id, v)} />
            : r.kind === 'long'
              ? <TextArea value={val(r.id)} onChange={(v) => set(r.id, v)} />
              : <TextInput value={val(r.id)} onChange={(v) => set(r.id, v)} />}
        </Field>
      ))}
      {/* ★ 1230 C220 장면 속 상품 · 색 = 줄마다 고침(그 줄에 있는 칸만 · 자리는 만들 때 정해짐) */}
      {items.map((x, i) => (
        <Field key={i} label={`${i + 1}번째 ${look === 'colors' ? '색' : '상품'}`}>
          <div style={{ display: 'grid', gap: 6 }}>
            <TextInput value={itemText(x, 'name')} onChange={(v) => setItem(i, { name: v })} placeholder="이름" />
            {'price' in x && <TextInput value={itemText(x, 'price')} onChange={(v) => setItem(i, { price: v.replace(/[^0-9]/g, '') })} placeholder="정가(숫자)" />}
            {'sale_price' in x && <TextInput value={itemText(x, 'sale_price')} onChange={(v) => setItem(i, { sale_price: v.replace(/[^0-9]/g, '') || null })} placeholder="판매가(있으면)" />}
            {'url' in x && <TextInput value={itemText(x, 'url')} onChange={(v) => setItem(i, { url: v })} placeholder="상품 주소 https://" />}
            {look === 'film' && i > 0 && <TextInput value={itemText(x, 'line')} onChange={(v) => setItem(i, { line: v })} placeholder="사진 위 한 줄" />}
            {(look === 'film' || look === 'colors') && <ImageUploader value={itemText(x, 'image')} onChange={(v: string) => swapPhoto(i, v)} />}
          </div>
        </Field>
      ))}
    </>
  );
}
