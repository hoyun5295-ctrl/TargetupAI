/**
 * ★ 2026-12-19 C196 맞춤 제안 영상 쪽 예시 CF 고르기(설계서 docs/2026-12-19-c196-pitch-cf-choice-design.md §5)
 *   후보표 = utils/pitch-cf.ts 하나 · 첫 줄 = 지금 레시피 예시 · 새 후보 = 공개 폴더 밖 · 렌더 = 고른 영상 · 공통 Team 제안 변경 0.
 *   초안 고르기 · 판 · 발급 = pitch-images-1203.test.ts 「C196」 절.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pitchCfChoices, pitchCfOf, pitchCfBytes } from '../pitch-cf';
import { PITCH_TEMPLATES, PITCH_TEMPLATE_KEYS, renderPitchHtml, pitchVisibleText, type PitchTemplateKey } from '../pitch-template';
import { CF_RECIPES, recipeOf } from '../video-cf-recipes';

const REPO = path.resolve(__dirname, '../../../../..');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const input = (key: PitchTemplateKey, cf?: string) => ({
  template: key, company: '시험 업체',
  products: Array.from({ length: PITCH_TEMPLATES[key].productCount }, (_, i) => `제품 ${i + 1}`),
  images: Object.fromEntries(PITCH_TEMPLATES[key].slots.map((s) => [s.id, PNG])),
  ...(cf ? { cf } : {}),
});
const videoSha = (html: string): string | null => {
  const m = /<video class="cf" src="data:video\/mp4;base64,([A-Za-z0-9+/=]+)"/.exec(html);
  return m ? sha(Buffer.from(m[1], 'base64')) : null;
};
const DEFAULTS: Record<PitchTemplateKey, string> = { beauty: 'beauty-kyeolon', fashion: 'fashion-soyo', food: 'food-ohudam', commerce: 'commerce-haru', derma: 'clinic-thermage' };
const NEW = ['kyeolon-sera', 'bikini-sera'];

describe('① 후보표', () => {
  it('틀마다 첫 줄 = 지금 레시피 예시(id · 해시) · id 틀 안에서 하나 · 파일 해시 맞음', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const list = pitchCfChoices(key);
      expect(list[0].id, key).toBe(DEFAULTS[key]);
      expect(list[0].sha256, key).toBe(recipeOf(DEFAULTS[key])!.sample.sha256);
      expect(new Set(list.map((c) => c.id)).size, key).toBe(list.length);
      for (const c of list) expect(pitchCfBytes(c), `${key} ${c.id}`).not.toBeNull();
    }
    expect(pitchCfChoices('beauty').map((c) => c.id)).toEqual(['beauty-kyeolon', 'kyeolon-sera']);
    expect(pitchCfChoices('fashion').map((c) => c.id)).toEqual(['fashion-soyo', 'bikini-sera']);
    for (const key of ['food', 'commerce', 'derma'] as const) expect(pitchCfChoices(key)).toHaveLength(1);
  });
  it('새 후보 둘 = backend/assets/pitch-cf · frontend/public 어디에도 같은 해시 영상 0', () => {
    const own = path.join(REPO, 'packages', 'backend', 'assets', 'pitch-cf');
    const news = PITCH_TEMPLATE_KEYS.flatMap((k) => pitchCfChoices(k)).filter((c) => NEW.includes(c.id));
    expect(news.map((c) => c.id).sort()).toEqual([...NEW].sort());
    for (const c of news) expect(path.dirname(c.file)).toBe(own);
    const pub: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(mp4|mov|webm)$/i.test(e.name)) pub.push(sha(fs.readFileSync(p)));
      }
    };
    walk(path.join(REPO, 'packages', 'frontend', 'public'));
    for (const c of news) expect(pub, c.id).not.toContain(c.sha256);
  });
  it('pitchCfOf = 값 없음 · null · 빈 글 = 기본 · 다른 틀 후보 · 모르는 값 · 문자열 아님 = null', () => {
    for (const v of [undefined, null, '']) expect(pitchCfOf('beauty', v)?.id).toBe('beauty-kyeolon');
    for (const v of ['bikini-sera', 'fashion-soyo', 'nobody', 3, ['kyeolon-sera']]) expect(pitchCfOf('beauty', v)).toBeNull();
    expect(pitchCfOf('fashion', 'bikini-sera')?.id).toBe('bikini-sera');
  });
});

describe('② 렌더 = 고른 영상', () => {
  it('cf 없음 = 기본 영상(지금과 같은 바이트) · 고르면 그 영상 · 가상 브랜드 글 · 대사 · 모델 이름 글자 0', () => {
    for (const key of PITCH_TEMPLATE_KEYS) expect(videoSha(renderPitchHtml(input(key))), key).toBe(recipeOf(DEFAULTS[key])!.sample.sha256);
    const cases: Array<[PitchTemplateKey, string, string]> = [['beauty', 'kyeolon-sera', '가상 브랜드 결온, 신상 세럼 소개'], ['fashion', 'bikini-sera', '가상 브랜드 썸머라인, 여름 수영복 소개']];
    for (const [key, cf, cap] of cases) {
      const html = renderPitchHtml(input(key, cf));
      expect(videoSha(html), cf).toBe(pitchCfOf(key, cf)!.sha256);
      const sec = pitchVisibleText(html.slice(html.indexOf('data-kind="video"'), html.indexOf('data-kind="services"')));
      expect(sec, cf).toContain(cap);
      for (const w of ['세라', 'Ms.한줄', '비키니']) expect(sec, `${cf} ${w}`).not.toContain(w);
    }
  });
  it('틀 밖 후보 = 렌더 거절(미리보기도)', () => {
    expect(() => renderPitchHtml(input('beauty', 'bikini-sera'))).toThrow();
    expect(() => renderPitchHtml({ ...input('food', 'kyeolon-sera'), preview: true })).toThrow();
  });
});

describe('③ 공통 제안 · 영상 스튜디오 변경 0', () => {
  it('Team 한줄로 제안(team-pitch) 빌드 · 영상 스튜디오 예시(CF_RECIPES)에 새 후보 0', () => {
    for (const f of ['build.js', 'base.js']) {
      const src = fs.readFileSync(path.join(REPO, 'docs', 'mockups', 'team-pitch', f), 'utf8');
      for (const w of [...NEW, 'pitch-cf', 'bikini']) expect(src, `${f} ${w}`).not.toContain(w);
    }
    const ids = CF_RECIPES.map((r) => r.id);
    for (const id of NEW) expect(ids).not.toContain(id);
  });
});
