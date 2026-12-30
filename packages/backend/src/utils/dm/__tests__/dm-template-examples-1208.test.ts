/**
 * ★ 1208 C180 §7-2 템플릿 미리보기 예시 채움 계약 — 칸 이름 견본 0 · 글 칸 다 참 · 사진 = 공개 파일 실물 · 꼬리 ○○ · 도달 주소 0 ·
 * 갤러리 예시 표 · 부채 키 = 등록부 키 · 첫 화면 배선(글자 계약). DB = 가짜.
 * 설계서 = docs/2026-12-08-c180-dm-email-first-screen-design.md
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

vi.mock('../../../config/database', () => ({ query: vi.fn(async () => ({ rows: [] })) }));
// ★ 2026-12-16 C190 갤러리 업종 = 브랜드 범위 CT(brandBasicOf) 한 곳
vi.mock('../../brand-scope', async (orig) => ({ ...(await orig<typeof import('../../brand-scope')>()), brandBasicOf: vi.fn(async () => ({ industry_code: 'food' })) }));

import { DM_TEMPLATES, templatesFor, templateBlocksFor, type TemplateChannel } from '../dm-template-registry';
import { TPL_BLOCK_FIELDS } from '../dm-template-blocks';
import { templatePreviewHtml, templateGalleryOf } from '../dm-template-build';
import { templateExampleOf } from '../dm-template-examples';

const FRONT = resolve(__dirname, '../../../../../frontend');
const front = (p: string) => readFileSync(resolve(FRONT, 'src', p), 'utf8');
const CHANNELS: TemplateChannel[] = ['dm', 'email'];
const AGES = ['base', 'senior'] as const;
// 칸 이름(옛 견본 글) — 예시 채움 뒤 미리보기에 남으면 안 된다
const LABELS = ['브랜드 이름', '머리 위 작은 글', '머리 글', '특징 1', '순서 제목', '1단계 설명', '사진 제목', '기획전 제목', '이벤트 제목', '단추 글', '상품 이름'];
const srcsOf = (html: string) => [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)].map((m) => m[1].replace(/^https?:\/\/[^/]+/, ''));

describe('미리보기 = 예시 브랜드로 채움', () => {
  it('1 · 등록부 전 템플릿 × DM · 메일 × 연령 = 칸 이름 0 · dm-sample.svg 0 · 예시 브랜드 이름 있음', () => {
    for (const ch of CHANNELS) for (const t of templatesFor(ch)) for (const age of AGES) {
      const html = templatePreviewHtml(t, age, ch);
      for (const l of LABELS) expect(html, `${ch} ${t.key} ${l}`).not.toContain(l);
      expect(html, t.key).not.toContain('dm-sample.svg');
      expect(html, t.key).toContain(templateExampleOf(t).brand);
    }
  });

  it('2 · 판마다 읽는 글 칸 · 사람 칸이 다 참', () => {
    for (const ch of CHANNELS) for (const t of templatesFor(ch)) {
      const ex = templateExampleOf(t);
      for (const b of templateBlocksFor(t, ch)) {
        if (b.type !== 'tpl' || b.block === 'head' || b.block === 'frame') continue;
        const block = b.block === 'hero_poster' ? 'hero_photo' : b.block; // 미리보기 = 포스터 없음 → 사진 첫 화면
        for (const f of TPL_BLOCK_FIELDS[block]) {
          if (f.human || (f.kind !== 'text' && f.kind !== 'long')) continue;
          expect(ex.copy[`${block}.${f.id}`], `${ch} ${t.key} ${block}.${f.id}`).toBeTruthy();
        }
      }
      for (const k of ['price', 'sale_price', 'benefit', 'period', 'total_quantity', 'ends_at', 'draw_at', 'store_address', 'cta_url']) expect(ex.human[k], `${t.key} ${k}`).toBeTruthy();
    }
  });

  it('3 · 사진 = /templates/examples/ · looks/ · event- 만 · 그 파일이 frontend/public 에 있음', () => {
    for (const ch of CHANNELS) for (const t of [...templatesFor(ch), ...templatesFor(ch, 2)]) {
      const srcs = srcsOf(templatePreviewHtml(t, 'base', ch));
      expect(srcs.length, t.key).toBeGreaterThan(0);
      for (const s of srcs) {
        expect(s, `${ch} ${t.key}`).toMatch(/^\/templates\/(examples\/|looks\/|event-)/);
        expect(existsSync(resolve(FRONT, 'public', s.slice(1))), s).toBe(true);
      }
    }
  });

  it('4 · 꼬리 = ○○ 그대로 · 예시 값에 080 · 수신거부 · example.invalid 밖 주소 0', () => {
    for (const t of DM_TEMPLATES) {
      const json = JSON.stringify(templateExampleOf(t));
      expect(json, t.key).not.toMatch(/080-|수신거부/);
      for (const u of json.match(/https?:\/\/[^"\s]+/g) || []) expect(u, t.key).toMatch(/^https:\/\/example\.invalid/);
    }
    expect(templatePreviewHtml(DM_TEMPLATES[0], 'base', 'dm')).toContain('000-00-00000');
  });

  it('5 · 갤러리 카드마다 예시 표(브랜드 · 제목)', async () => {
    for (const ch of CHANNELS) {
      const g = await templateGalleryOf({ companyId: 'c0000000-0000-4000-8000-000000000000', userId: null }, ch);
      for (const c of g.templates) {
        expect(c.example.brand, c.key).toBeTruthy();
        expect(c.example.subject, c.key).toBeTruthy();
      }
    }
  });
});

describe('첫 화면 배선(글자 계약)', () => {
  it('6 · 부채 키 = DM 다섯 · 메일 일곱 · 등록부 채널 판에 다 있음', () => {
    const src = front('components/make/hub/HubCards.tsx');
    const block = (name: string) => {
      const m = new RegExp(`${name}\\s*:\\s*\\[([^\\]]*)\\]`).exec(src);
      return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
    };
    const want = { dm: 5, email: 7 } as const;
    for (const ch of CHANNELS) {
      const keys = block(ch);
      expect(keys, ch).toHaveLength(want[ch]);
      const reg = new Set(templatesFor(ch, 2).map((t) => t.key));
      for (const k of keys) expect(reg.has(k), `${ch} ${k}`).toBe(true);
    }
  });

  it('7 · 두 화면 시작 카드 = 「그 밖에」 만 · 인라인 목록 절 0 · 완성 이미지 탭 0 · 창 = dialog · 줄임 움직임', () => {
    for (const p of ['pages/DmBuilderPage.tsx', 'pages/EmailCampaignsPage.tsx']) {
      const s = front(p);
      expect(s, p).toMatch(/items:\s*\[\]/);
      expect(s, p).not.toContain('재료로 만들기');
      expect(s, p).not.toContain('listLimit');
    }
    expect(front('components/dm/template/DmTemplateGallery.tsx')).not.toContain("'IMG'");
    const modal = front('components/make/hub/HubModal.tsx');
    expect(modal).toContain('role="dialog"');
    expect(modal).toContain('aria-modal');
    expect(front('styles/make-hub.css')).toContain('prefers-reduced-motion');
  });
});
