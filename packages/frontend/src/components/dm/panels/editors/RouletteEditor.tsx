import type { RouletteProps, RouletteSegment } from '../../../../utils/dm-section-defaults';
import { Field, TextInput, Toggle, Select } from '../FormControls';
import { RepeatableList } from '../RepeatableList';
import type { EditorProps } from '../SectionPropsEditor';
import { useDmBuilderStore } from '../../../../stores/dmBuilderStore';
import PresetListUpload from './PresetListUpload';

const genId = () => 's-' + Math.random().toString(36).slice(2, 9);

export default function RouletteEditor({ props, onUpdate, sectionId }: EditorProps<RouletteProps>) {
  const dmId = useDmBuilderStore((s) => s.dmId);
  const dirty = useDmBuilderStore((s) => s.isDirty);
  const segments = props.segments || [];
  const setSeg = (i: number, patch: Partial<RouletteSegment>) =>
    onUpdate({ segments: segments.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) });
  const move = (from: number, to: number) => { const a = [...segments]; const [m] = a.splice(from, 1); a.splice(to, 0, m); onUpdate({ segments: a }); };
  const sumPct = Math.round(segments.reduce((acc, s) => acc + (s.probability || 0), 0) * 100);

  const winMode = props.win_mode || 'random';
  return (
    <>
      {/* ★ 1206 §26-4 C 즉석 놀이 넷 · 당첨 방식 · 참여 자격(없음 = 지금 룰렛 그대로) */}
      <Field label="놀이" hint="결과는 서버가 먼저 정하고 화면은 움직임만 보여 줘요">
        <Select value={props.game || 'wheel'} onChange={(v) => onUpdate({ game: v })} options={[
          { value: 'wheel', label: '룰렛 돌리기' }, { value: 'scratch', label: '복권 긁기' },
          { value: 'gift', label: '선물상자 고르기' }, { value: 'capsule', label: '캡슐 뽑기' },
        ]} />
      </Field>
      <Field label="당첨 방식" hint="엑셀 지정은 보내기 전에 아래 [명단 엑셀 올리기]로 명단을 넣어요">
        <Select value={winMode} onChange={(v) => onUpdate({ win_mode: v })} options={[
          { value: 'random', label: '모두 확률(100% 랜덤)' },
          { value: 'preset_only', label: '엑셀로 정한 사람만 당첨' },
          { value: 'mixed', label: '섞기(엑셀 지정 + 나머지 확률)' },
        ]} />
      </Field>
      {winMode !== 'random' && sectionId && (
        <Field label="당첨자 명단">
          <PresetListUpload dmId={dmId} dirty={dirty} sectionId={sectionId} kind="instant"
            prizes={segments.filter((s) => Number(s.prize_count) > 0 && s.reward_description).map((s, i) => ({ rank: i + 1, name: String(s.reward_description) }))} />
        </Field>
      )}
      <Field label="참여 자격" hint={winMode === 'random' ? '수량이 있는 경품은 문자 · 메일로 받은 분만 당첨돼요' : '엑셀 지정 방식은 문자 · 메일로 받은 분만 참여해요'}>
        <Select value={winMode === 'random' ? (props.entry || 'anyone') : 'token_only'} onChange={(v) => onUpdate({ entry: v })} options={[
          { value: 'token_only', label: '문자 · 메일로 받은 분만' }, { value: 'anyone', label: '링크를 가진 누구나' },
        ]} />
      </Field>
      <Field label="룰렛 칸" hint="재고>0 + 경품명 = 당첨 칸, 나머지는 꽝">
        <RepeatableList
          items={segments}
          addLabel="+ 칸 추가"
          max={12}
          onAdd={() => onUpdate({ segments: [...segments, { id: genId(), label: '꽝', probability: 0 }] })}
          onRemove={(i) => onUpdate({ segments: segments.filter((_, idx) => idx !== i) })}
          onMove={move}
          renderItem={(s, i) => (
            <>
              <TextInput value={s.label} onChange={(v) => setSeg(i, { label: v })} placeholder="칸 이름 (예: 1등 / 꽝)" />
              <div style={{ height: 6 }} />
              <div style={{ display: 'flex', gap: 6 }}>
                <TextInput type="number" value={Math.round((s.probability || 0) * 100)} onChange={(v) => setSeg(i, { probability: v ? Number(v) / 100 : 0 })} placeholder="당첨 확률 %" />
                <TextInput type="number" value={s.prize_count} onChange={(v) => setSeg(i, { prize_count: v ? Number(v) : undefined })} placeholder="재고(0=꽝)" />
              </div>
              <div style={{ height: 6 }} />
              <TextInput value={s.reward_description} onChange={(v) => setSeg(i, { reward_description: v })} placeholder="경품명 (재고>0일 때)" />
            </>
          )}
        />
      </Field>
      <div style={{ fontSize: 11, fontWeight: 700, color: sumPct === 100 ? 'var(--dm-neutral-600)' : '#d97706', marginBottom: 10 }}>
        확률 합계: {sumPct}%{sumPct !== 100 ? ' (100%를 권장합니다)' : ''}
      </div>
    </>
  );
}
