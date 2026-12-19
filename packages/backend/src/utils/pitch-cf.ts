/**
 * ★ 2026-12-19 C196 CT 맞춤 제안 영상 쪽 예시 CF 후보(설계서 docs/2026-12-19-c196-pitch-cf-choice-design.md §3-1)
 *   Harold 1219 「비키니 … 맞춤 제안으로 두고 공통제안에선 안보이게 · 세라로 화장품 결온 CF 하나 만들어서 골라 선택할 수 있게」
 *   틀마다 후보 목록 하나 · 첫 줄 = 기본 = 지금 레시피 예시 그대로(글 · 파일 · 해시 = 레시피 CT 에서 읽음 · 복사 0).
 *   새 후보 파일 = backend/assets/pitch-cf(정적 공개 길 0 · hanjul.ai 주소로 받을 길 0) · 바이트 = 해시가 맞을 때만.
 *   ⛔ 공통 Team 제안(docs/mockups/team-pitch) · 영상 스튜디오 예시(CF_RECIPES)는 이 표를 읽지 않는다.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { recipeOf } from './video-cf-recipes';
import type { PitchTemplateKey } from './pitch-template';

export interface PitchCfChoice {
  id: string;
  /** 발급 화면 카드 글(직원만 봄) */
  label: string;
  /** 페이지 글 「가상 브랜드 {brand}, {kind}」 */
  brand: string;
  kind: string;
  /** 파일 절대 경로 · 해시 */
  file: string;
  sha256: string;
}

const HUB_DIR = path.resolve(__dirname, '../../../frontend/public/hub/video');
const OWN_DIR = path.resolve(__dirname, '../../assets/pitch-cf');

function fromRecipe(id: string, label: string): PitchCfChoice {
  const r = recipeOf(id);
  if (!r) throw new Error(`맞춤 제안 영상 레시피가 없습니다(${id})`);
  return { id, label, brand: r.labels.brand, kind: r.labels.kind, file: path.join(HUB_DIR, r.sample.file), sha256: r.sample.sha256 };
}

let table: Record<PitchTemplateKey, readonly PitchCfChoice[]> | null = null;
/** 틀 → 후보(첫 줄 = 기본) · 처음 부를 때 한 번 만든다(부팅 때 던지지 않게) */
function choices(): Record<PitchTemplateKey, readonly PitchCfChoice[]> {
  if (!table) {
    const kyeolon = fromRecipe('beauty-kyeolon', '결온 세럼 · Ms.한줄');
    table = {
      beauty: [
        kyeolon,
        { id: 'kyeolon-sera', label: '결온 세럼 · 세라', brand: kyeolon.brand, kind: kyeolon.kind, file: path.join(OWN_DIR, 'kyeolon-sera.mp4'), sha256: 'bf8b7b1cf9f56e5351a06cc05af9854a8d4477fadeb3a7af2fae77f1bb66c780' },
      ],
      fashion: [
        fromRecipe('fashion-soyo', '울 케이블 니트 · Ms.한줄'),
        { id: 'bikini-sera', label: '블랙 비키니 · 세라', brand: '썸머라인', kind: '여름 수영복 소개', file: path.join(OWN_DIR, 'bikini-sera.mp4'), sha256: 'cff0630080f3440e2ac51037b7f056aeba11c9eb544ebf53967c8a8f9467806a' },
      ],
      food: [fromRecipe('food-ohudam', '메이플 크림 · Ms.한줄')],
      commerce: [fromRecipe('commerce-haru', '호텔 수건 · Ms.한줄')],
      derma: [fromRecipe('clinic-thermage', '써마지 FLX · Ms.한줄')],
    };
  }
  return table;
}

export const pitchCfChoices = (t: PitchTemplateKey): readonly PitchCfChoice[] => choices()[t] ?? [];

/** 틀의 후보 하나 · id 없음(undefined · null · 빈 글) = 기본 · 후보 밖 = null */
export function pitchCfOf(t: PitchTemplateKey, id?: unknown): PitchCfChoice | null {
  const list = pitchCfChoices(t);
  if (id === undefined || id === null || id === '') return list[0] ?? null;
  return (typeof id === 'string' && list.find((c) => c.id === id)) || null;
}

const bytesCache = new Map<string, Buffer>();
/** 후보 영상 바이트(해시가 맞을 때만 · 아니면 null · 맞은 것만 기억) */
export function pitchCfBytes(c: PitchCfChoice): Buffer | null {
  const hit = bytesCache.get(c.id);
  if (hit) return hit;
  let buf: Buffer;
  try { buf = fs.readFileSync(c.file); } catch { return null; }
  if (crypto.createHash('sha256').update(buf).digest('hex') !== c.sha256) return null;
  bytesCache.set(c.id, buf);
  return buf;
}

const srcCache = new Map<string, string>();
/** 영상 쪽 data 주소(공개 페이지 CSP media-src data:) · 파일 없음 · 해시 틀림 = 던짐(렌더 거절 · 다른 영상으로 몰래 바뀌지 않게) */
export function pitchCfSrc(c: PitchCfChoice): string {
  let src = srcCache.get(c.id);
  if (!src) {
    const buf = pitchCfBytes(c);
    if (!buf) throw new Error(`맞춤 제안 영상 파일이 없거나 해시가 다릅니다(${c.id})`);
    src = `data:video/mp4;base64,${buf.toString('base64')}`;
    srcCache.set(c.id, src);
  }
  return src;
}
