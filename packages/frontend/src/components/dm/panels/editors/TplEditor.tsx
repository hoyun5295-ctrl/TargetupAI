import { useEffect, useState } from 'react';
import type { TplProps } from '../../../../utils/dm-section-defaults';
import { Field, TextInput, TextArea, Select, ImageUploader } from '../FormControls';
import type { EditorProps } from '../SectionPropsEditor';
import { renderTpl, type TplFieldRow } from '../../tpl-api';

// ★ 1206 §26-4 템플릿 블록 칸 표 — 칸 목록 = 서버 블록 칸 표(TPL_BLOCK_FIELDS) · 목록 칸(상품 · 경품 · 사진 묶음)은 만들기 재료가 채운다
export default function TplEditor({ props, onUpdate }: EditorProps<TplProps>) {
  const [rows, setRows] = useState<TplFieldRow[] | null>(null);
  const fields = props.fields || {};
  useEffect(() => {
    let live = true;
    renderTpl({ block: props.block, fields: {} }).then((r) => { if (live) setRows(r.fields); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [props.block]);
  const val = (id: string) => (fields[id] === undefined || fields[id] === null ? '' : String(fields[id]));
  const set = (id: string, v: string) => onUpdate({ fields: { ...fields, [id]: v } });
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
    </>
  );
}
