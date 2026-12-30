/**
 * ★ 1230 C220 §0 — 이미 만든 템플릿 DM · 메일과 직접 만든 참여 블록은 한 바이트도 안 바뀐다.
 * 기준 = 장면을 넣기 전 코드로 떠 둔 섹션 + 그 HTML 의 지문(fixtures/c220-old-1230.json). 다시 뜨기 = C220_SNAP=1(장면을 넣기 전 코드에서만).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { DM_TEMPLATES, templatesFor, templateWizardFor, templateBlocksFor, templateLabelFor } from '../dm-template-registry';
import { templatePreviewSections, templateQuoteOf } from '../dm-template-build';
import { renderDmViewerHtml } from '../dm-viewer';
import { renderEmailSections } from '../../email/email-section-renderer';
import { createSection } from '../dm-section-registry';

const FILE = path.join(__dirname, 'fixtures', 'c220-old-1230.json');
const sha = (x: string) => createHash('sha256').update(x).digest('hex').slice(0, 24);
const html = (ch: string, sections: any[]) => ch === 'email'
  ? renderEmailSections(sections, { brandKit: null, design: null, publicBase: 'https://hanjul.ai' })
  : renderDmViewerHtml({ id: 'd', title: 't', layout_mode: 'scroll', sections }, '/api/dm/v');
const senior = (secs: any[]) => secs.map((s) => (s.type === 'tpl' ? { ...s, props: { ...s.props, age: 'senior' } } : s));

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-30T03:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

/** Team · 이미 열어 둔 화면이 읽는 옛 목록(set 없음) — 키 순서 · 이름 · 칸 · 블록 줄 · 견적 */
const lists = () => Object.fromEntries((['dm', 'email'] as const).map((ch) => [ch, templatesFor(ch).map((t) => ({ key: t.key, branch: t.branch, ...templateLabelFor(t, ch), industry: t.industry, ages: t.ages, wizard: templateWizardFor(t, ch), blocks: templateBlocksFor(t, ch), quote: templateQuoteOf(t, ch) }))]));

function snap() {
  const q = (id: string, type: string, options: string[]) => ({ id, type, question: `질문 ${id}`, options, required: true });
  const own = (k: string, type: any, props: any) => ({ k, ch: 'dm', sections: [createSection(type, `s-${k}`, 0, props)] });
  const rows: any[] = [
    ...['wheel', 'scratch', 'gift', 'capsule'].map((game) => own(`roulette-${game}`, 'roulette', { game, win_mode: 'random', entry: 'token_only', segments: [{ id: '1', label: '커피', probability: 0.3 }, { id: '2', label: '다음 기회에', probability: 0.7 }] })),
    own('survey', 'survey', { title: '설문', questions: [q('a', 'single', ['가', '나']), q('b', 'multiple', ['다', '라']), q('c', 'text', []), q('d', 'rating', [])], show_progress: true, completion_reward_text: '감사 쿠폰' }),
    own('limited', 'limited_quantity', { title: '한정', total_quantity: 30 }),
    own('countdown', 'countdown', { end_datetime: '2027-01-10T18:00' }),
    own('coupon', 'instant_coupon', { coupon_label: '20% 할인', expires_at: '2027-01-10T18:00', usage_instructions: '계산할 때 보여 주세요' }),
    own('poll', 'poll', { question: '무엇이 좋나요', options: [{ id: 'x', label: '빨강' }, { id: 'y', label: '파랑' }] }),
  ];
  for (const t of DM_TEMPLATES) for (const ch of ['dm', 'email'] as const) {
    if (ch === 'email' && t.branch === 'C' && t.key !== 'tpl:c-wheel') continue;
    rows.push({ k: t.key, ch, sections: templatePreviewSections(t, 'base', ch) });
  }
  for (const r of rows) { r.sha = sha(html(r.ch, r.sections)); r.senior = sha(html(r.ch, senior(r.sections))); }
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ rows, lists: lists() }));
}

describe('옛 DM · 메일 = 바이트 그대로', () => {
  it('떠 둔 섹션마다 지금 렌더가 같은 HTML', () => {
    if (process.env.C220_SNAP) snap();
    const { rows } = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    expect(rows.filter((r: any) => r.ch === 'dm').length).toBe(27 + 9);
    expect(rows.filter((r: any) => r.ch === 'email').length).toBe(23);
    const bad = rows.filter((r: any) => sha(html(r.ch, r.sections)) !== r.sha || sha(html(r.ch, senior(r.sections))) !== r.senior).map((r: any) => `${r.ch} ${r.k}`);
    expect(bad).toEqual([]);
  });
  it('옛 목록(set 없음) = 키 순서 · 칸 · 블록 줄 · 견적 그대로', () => {
    expect(JSON.parse(JSON.stringify(lists()))).toEqual(JSON.parse(fs.readFileSync(FILE, 'utf8')).lists);
  });
});
