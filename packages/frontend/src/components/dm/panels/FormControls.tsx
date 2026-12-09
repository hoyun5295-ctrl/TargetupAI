/**
 * FormControls — 속성 패널에서 공용으로 쓰이는 입력 컨트롤 묶음.
 * 디자인 토큰(var(--dm-*))을 참조.
 */
import type { ChangeEvent, ReactNode } from 'react';
import { createContext, useContext, useRef, useState } from 'react';
import axios from 'axios';
import { watchProxyRefusals } from '../../../utils/team-proxy-mode';
import { dmImageUrl } from '../../../utils/dm-image-url';
import { linkReason } from '../../../utils/link-check';
import { DateTimeField } from '../../DateTimeField';
// ★ 2026-07-19 P4: 에셋 라이브러리 불러오기 — DM 에디터 전 이미지 필드 + 이메일 비주얼 에디터 일괄 적용
import AssetLibraryPickerModal from '../../assets/AssetLibraryPickerModal';

const api = axios.create({ baseURL: '/api' });
watchProxyRefusals(api);   // ★ 2026-12-03 Team 대신 작업 막힘 안내(띠 아래 한 줄 · 답은 그대로)
api.interceptors.request.use((cfg) => {
  const t = localStorage.getItem('token');
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

// ────────────── 공용 스타일 ──────────────

const inputStyle: React.CSSProperties = {
  width: '100%',
  height: 30,
  padding: '0 8px',
  border: '1px solid var(--dm-neutral-200)',
  borderRadius: 6,
  fontSize: 12,
  background: 'var(--dm-bg)',
  color: 'var(--dm-neutral-900)',
  outline: 'none',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--dm-neutral-700)',
  marginBottom: 4,
};

// ────────────── Field (라벨 + 입력) ──────────────

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <label style={labelStyle}>{label}</label>
      {children}
      {hint && <div style={{ fontSize: 10, color: 'var(--dm-neutral-500)', marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

// ────────────── 텍스트 ──────────────

/**
 * ★2026-09-22 `type="url"` 칸은 **주소 결함을 그 자리에서 알려 준다.**
 * 이 컴포넌트를 DM 편집기의 링크 칸 전부가 쓰므로(CTA·쿠폰·갤러리·상품카드·탭카드·슬라이드·지도·임베드)
 * 여기 한 곳에 걸면 그 전부가 함께 걸린다. 판정은 공용 CT(`utils/link-check`)가 소유한다.
 * ⛔ 값을 고쳐 주지 않는다 — 무엇이 틀렸는지만 보여 주고 고객이 고친다. 입력을 막지도 않는다
 *    (타이핑 중간 상태까지 빨갛게 만들면 방해가 된다 — 포커스가 빠진 뒤에만 판정한다).
 */
export function TextInput({
  value, onChange, placeholder, type = 'text', min, max,
}: {
  value: string | number | undefined;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: 'text' | 'number' | 'url' | 'tel' | 'email';
  min?: number;
  max?: number;
}) {
  const [touched, setTouched] = useState(false);
  const reason = type === 'url' && touched ? linkReason(value ?? '', '주소는') : '';
  return (
    <>
      <input
        type={type}
        value={value ?? ''}
        onChange={(e) => { setTouched(false); onChange(e.target.value); }}
        onBlur={() => setTouched(true)}
        placeholder={placeholder}
        min={min}
        max={max}
        style={reason ? { ...inputStyle, borderColor: '#f43f5e' } : inputStyle}
      />
      {reason && (
        <p style={{ margin: '4px 2px 0', fontSize: 11, lineHeight: 1.5, color: '#e11d48' }}>{reason}</p>
      )}
    </>
  );
}

export function TextArea({
  value, onChange, placeholder, rows = 3,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <textarea
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      style={{ ...inputStyle, height: 'auto', minHeight: rows * 18 + 16, padding: 8, resize: 'vertical', lineHeight: 1.5 }}
    />
  );
}

// ────────────── 줄 목록(한 줄에 하나) ──────────────

/** 저장값 = 빈 줄만 뺀 줄 목록(줄 안 공백 보존). 줄 목록 칸의 쓰기는 이 한 곳만 거친다. */
export function toLines(draft: string): string[] {
  return draft.split('\n').filter((s) => s.trim().length > 0);
}

/**
 * ★ 2026-10-14 (임은지 접수 1014 ①) "한 줄에 하나" 칸의 유일한 구현.
 * 옛 방식(값을 join('\n')으로 보여 주고 onChange마다 split·trim·filter로 저장)은 Enter를 치는 순간 빈 줄이 걸러져
 * 줄바꿈이 안 됐고, 글자 사이 공백도 trim에 지워져 "매우 만족"을 칠 수 없었다.
 * 여기서는 **초안 문자열을 자기 state로** 들고, 저장값(string[])은 toLines 한 곳에서만 만든다.
 * 바깥 값이 초안의 정리 결과와 다를 때(다른 문항으로 바뀜·되돌리기)만 초안을 바깥 값으로 교체한다.
 * 게이트 = backend dm-editor-coverage.test.ts(편집기 onChange 안 split 0건).
 */
export function LineListInput({
  value, onChange, placeholder, rows = 3, hint,
}: {
  value: string[] | undefined;
  onChange: (lines: string[]) => void;
  placeholder?: string;
  rows?: number;
  hint?: string;
}) {
  const outside = (value || []).join('\n');
  const [draft, setDraft] = useState(outside);
  const [seen, setSeen] = useState(outside);
  if (outside !== seen) {
    // 바깥 값이 바뀌었다 — 내 초안의 정리 결과와 같으면(내가 방금 쓴 것) 초안을 지키고, 다르면 바깥 값으로
    setSeen(outside);
    if (toLines(draft).join('\n') !== outside) setDraft(outside);
  }
  return (
    <>
      <textarea
        value={draft}
        onChange={(e) => { setDraft(e.target.value); onChange(toLines(e.target.value)); }}
        placeholder={placeholder}
        rows={rows}
        style={{ ...inputStyle, height: 'auto', minHeight: rows * 18 + 16, padding: 8, resize: 'vertical', lineHeight: 1.5 }}
      />
      {hint && <div style={{ fontSize: 10, color: 'var(--dm-neutral-500)', marginTop: 3 }}>{hint}</div>}
    </>
  );
}

// ────────────── Select ──────────────

export function Select<T extends string>({
  value, onChange, options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      style={{ ...inputStyle, cursor: 'pointer' }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

// ────────────── Toggle (on/off) ──────────────

export function Toggle({ value, onChange, labelOn = '사용', labelOff = '미사용' }: { value: boolean; onChange: (v: boolean) => void; labelOn?: string; labelOff?: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      style={{
        height: 26,
        padding: '0 12px',
        borderRadius: 13,
        border: 'none',
        background: value ? 'var(--dm-primary)' : 'var(--dm-neutral-200)',
        color: value ? '#fff' : 'var(--dm-neutral-700)',
        fontSize: 11,
        fontWeight: 600,
        cursor: 'pointer',
      }}
    >
      {value ? labelOn : labelOff}
    </button>
  );
}

// ────────────── ColorPicker ──────────────

export function ColorPicker({ value, onChange }: { value: string | undefined; onChange: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <input
        type="color"
        value={value || '#000000'}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: 36, height: 28, padding: 0, border: '1px solid var(--dm-neutral-200)', borderRadius: 4, cursor: 'pointer', background: 'transparent' }}
      />
      <input
        type="text"
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder="#4f46e5"
        style={{ ...inputStyle, flex: 1, fontFamily: 'var(--dm-font-mono)', fontSize: 11 }}
      />
    </div>
  );
}

// ────────────── ColorOverride — 색상 직접 지정 + "기본색" 복귀 (2026-07-02) ──────────────

export function ColorOverride({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ flex: 1 }}>
        <ColorPicker value={value} onChange={(v) => onChange(v || undefined)} />
      </div>
      <button
        type="button"
        onClick={() => onChange(undefined)}
        title="직접 지정을 지우고 테마 기본색으로 돌아갑니다"
        style={{
          height: 28, padding: '0 10px', borderRadius: 6, border: '1px solid var(--dm-neutral-200)',
          background: value ? 'var(--dm-bg)' : 'var(--dm-neutral-200)', color: 'var(--dm-neutral-700)',
          fontSize: 11, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
        }}
      >
        기본색
      </button>
    </div>
  );
}

// ────────────── DateTimePicker ──────────────

export function DateTimePicker({ value, onChange, quickPresets }: { value: string | undefined; onChange: (v: string) => void; quickPresets?: boolean }) {
  // ★ 2026-07-02 빠른 선택 — 마감시간 직접 고르기 어렵다는 신고. 전부 그날 23:59로 설정 후 입력칸에서 미세 조정.
  const presetChip = (label: string, make: () => Date) => (
    <button
      key={label}
      type="button"
      onClick={() => {
        const d = make();
        d.setHours(23, 59, 0, 0);
        onChange(d.toISOString());
      }}
      style={{
        height: 24, padding: '0 10px', borderRadius: 12, border: '1px solid var(--dm-neutral-200)',
        background: 'var(--dm-bg)', color: 'var(--dm-neutral-700)', fontSize: 11, cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );

  return (
    <div>
      {quickPresets && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
          {presetChip('7일 뒤', () => { const d = new Date(); d.setDate(d.getDate() + 7); return d; })}
          {presetChip('14일 뒤', () => { const d = new Date(); d.setDate(d.getDate() + 14); return d; })}
          {presetChip('30일 뒤', () => { const d = new Date(); d.setDate(d.getDate() + 30); return d; })}
          {presetChip('이달 말', () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0); })}
        </div>
      )}
      {/* 2026-07-07(2) — 브라우저 시간 스크롤 폐기: 날짜 캘린더 + 오전/오후 토글 + 시·분 직접 입력 */}
      <DateTimeField value={value || ''} onChange={onChange} tone="light" />
      {quickPresets && value && (
        <div style={{ fontSize: 10, color: 'var(--dm-neutral-500)', marginTop: 3 }}>
          선택된 마감: {(() => { try { const d = new Date(value); return isNaN(d.getTime()) ? value : d.toLocaleString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return value; } })()}
        </div>
      )}
    </div>
  );
}

// ────────────── 이미지 리사이즈 + 업로드 공용 ──────────────

/** 업로드 전 브라우저 canvas로 자동 축소(최대 1080px, JPEG 0.85). 작은 파일은 원본 유지, PNG/WebP는 포맷 보존. */
async function resizeForUpload(file: File, maxDim = 1080, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const dataUrl: string = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result as string);
      fr.onerror = () => reject(new Error('read'));
      fr.readAsDataURL(file);
    });
    const img: HTMLImageElement = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('img'));
      i.src = dataUrl;
    });
    const big = Math.max(img.width, img.height);
    if (big <= maxDim && file.size < 1.5 * 1024 * 1024) return file;
    const scale = Math.min(1, maxDim / big);
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    const outType = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, outType, outType === 'image/png' ? undefined : quality));
    return blob || file;
  } catch {
    return file;
  }
}

const blobExt = (b: Blob): string => (b.type === 'image/png' ? 'png' : b.type === 'image/webp' ? 'webp' : 'jpg');

/**
 * ★ 2026-10-19 B-1017-1④ 업로드 입구(채널별 요금제 문) — 기본 = DM. 이메일 편집기는 Provider 로 이메일 입구를 준다
 *   (옛: 이메일 편집기도 DM 입구라 이메일만 쓰는 요금제 회사가 편집기에서 사진을 못 올렸다).
 */
export const ImageUploadEndpointContext = createContext<string>('/dm/upload-image');

/** 단일 파일 리사이즈 후 업로드 → url (DmBuilderPage 완성 이미지 업로드에서도 재사용) */
export async function uploadOne(file: File, endpoint = '/dm/upload-image'): Promise<string> {
  const blob = await resizeForUpload(file);
  const fd = new FormData();
  fd.append('images', blob, `image.${blobExt(blob)}`);
  const res = await api.post(endpoint, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  const url = res.data?.images?.[0]?.url;
  if (!url) throw new Error('업로드 실패 (응답 형식 오류)');
  return url;
}

// ────────────── ImageUploader (단일) ──────────────

export function ImageUploader({
  value, onChange, label = '이미지',
}: {
  value: string | undefined;
  onChange: (url: string) => void;
  label?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const uploadEndpoint = useContext(ImageUploadEndpointContext);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [libOpen, setLibOpen] = useState(false);

  const handleFile = async (file: File) => {
    setUploading(true);
    setErr(null);
    try {
      onChange(await uploadOne(file, uploadEndpoint));
    } catch (e: any) {
      setErr(e?.response?.data?.error || e?.message || '업로드 실패');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'stretch' }}>
        {value ? (
          <div style={{ position: 'relative', width: 60, height: 60, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--dm-neutral-200)', flexShrink: 0 }}>
            <img src={dmImageUrl(value)} alt={label} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <button
              onClick={() => onChange('')}
              style={{ position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: 9, background: 'rgba(0,0,0,0.6)', color: '#fff', border: 'none', fontSize: 10, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >✕</button>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => ref.current?.click()}
          disabled={uploading}
          style={{
            flex: 1,
            minHeight: 30,
            padding: '6px 10px',
            border: '1px dashed var(--dm-neutral-300)',
            borderRadius: 6,
            background: 'var(--dm-bg)',
            color: 'var(--dm-neutral-700)',
            fontSize: 11,
            cursor: uploading ? 'wait' : 'pointer',
          }}
        >
          {uploading ? '업로드 중...' : value ? '이미지 변경' : `+ ${label} 업로드`}
        </button>
        <button
          type="button"
          onClick={() => setLibOpen(true)}
          disabled={uploading}
          title="에셋 라이브러리에서 선택"
          style={{
            minHeight: 30,
            padding: '6px 10px',
            border: '1px solid var(--dm-neutral-300)',
            borderRadius: 6,
            background: 'var(--dm-bg)',
            color: 'var(--dm-neutral-700)',
            fontSize: 11,
            cursor: uploading ? 'wait' : 'pointer',
            flexShrink: 0,
          }}
        >
          라이브러리
        </button>
      </div>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          e.target.value = '';
        }}
      />
      {err && <div style={{ fontSize: 10, color: 'var(--dm-error)', marginTop: 3 }}>{err}</div>}
      <AssetLibraryPickerModal open={libOpen} onClose={() => setLibOpen(false)} onPick={(a) => onChange(a.url)} />
    </div>
  );
}

// ────────────── MultiImageUploader (여러 장 일괄) ──────────────

export function MultiImageUploader({
  onAdd, label = '이미지', max = 20,
}: {
  onAdd: (urls: string[]) => void;
  label?: string;
  max?: number;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const uploadEndpoint = useContext(ImageUploadEndpointContext);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [libOpen, setLibOpen] = useState(false);

  const handleFiles = async (files: FileList) => {
    const arr = Array.from(files).slice(0, max);
    setUploading(true);
    setErr(null);
    const urls: string[] = [];
    try {
      for (let i = 0; i < arr.length; i++) {
        setProgress(`${i + 1}/${arr.length}장 업로드 중...`);
        try { urls.push(await uploadOne(arr[i], uploadEndpoint)); } catch { /* 개별 실패는 건너뜀 */ }
      }
      if (urls.length > 0) onAdd(urls);
      if (urls.length < arr.length) setErr(`${arr.length - urls.length}장 업로드 실패`);
    } finally {
      setUploading(false);
      setProgress('');
    }
  };

  return (
    <div style={{ marginBottom: 8 }}>
      <button
        type="button"
        onClick={() => ref.current?.click()}
        disabled={uploading}
        style={{
          width: '100%', padding: 8, border: '1px dashed var(--dm-primary)', borderRadius: 6,
          background: 'var(--dm-bg)', color: 'var(--dm-primary)', fontSize: 12, fontWeight: 600, cursor: uploading ? 'wait' : 'pointer',
        }}
      >
        {uploading ? (progress || '업로드 중...') : `+ ${label} 여러 장 한번에`}
      </button>
      <button
        type="button"
        onClick={() => setLibOpen(true)}
        disabled={uploading}
        style={{
          width: '100%', marginTop: 6, padding: 8, border: '1px dashed var(--dm-neutral-300)', borderRadius: 6,
          background: 'var(--dm-bg)', color: 'var(--dm-neutral-700)', fontSize: 12, fontWeight: 600, cursor: uploading ? 'wait' : 'pointer',
        }}
      >
        라이브러리에서 불러오기 (다중 선택)
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const fs = e.target.files;
          if (fs && fs.length) handleFiles(fs);
          e.target.value = '';
        }}
      />
      {err && <div style={{ fontSize: 10, color: 'var(--dm-error)', marginTop: 3 }}>{err}</div>}
      <AssetLibraryPickerModal
        open={libOpen}
        onClose={() => setLibOpen(false)}
        multiSelect
        onPick={(a) => onAdd([a.url])}
        onPickMany={(assets) => onAdd(assets.slice(0, max).map((a) => a.url))}
      />
    </div>
  );
}
