/**
 * ★ 1230 C224 예시 영상(설계 §2 · §3 · §9-4 · 5) = 파일 · 지문 · 줄 · 예시 모델이 서로 맞는지
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { CF_RECIPES, recipeOf } from '../video-cf-recipes';
import { CF_SHOWS } from '../video-cf-shows';
import { CF_PRODUCT_CUTS } from '../video-cf-product';
import { pickableCfModel, findCfModel } from '../video-cf-models';
import { readCfBrief } from '../video-cf';

const DIR = path.join(__dirname, '../../../../frontend/public/hub/video');
const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(path.join(DIR, f))).digest('hex');

describe('C224 보기만 하는 예시', () => {
  it('파일 · 지문 · 멈춘 그림 · 크기(2.6MB 아래) · 이름은 한 번씩', () => {
    for (const s of CF_SHOWS) {
      expect(sha(s.file), s.id).toBe(s.sha256);
      expect(fs.statSync(path.join(DIR, s.file)).size, s.id).toBeLessThan(2.6 * 1024 * 1024);
      expect(fs.existsSync(path.join(DIR, s.poster)), s.poster).toBe(true);
    }
    expect(new Set(CF_SHOWS.map((s) => s.id)).size).toBe(CF_SHOWS.length);
  });
  it('상품 CF 여섯 = 줄 시각이 우리 네 장면과 같음 · 여럿이 나오는 예시 하나 = 고를 수 있는 모델 셋', () => {
    const goods = CF_SHOWS.filter((s) => s.kind === 'product');
    expect(goods).toHaveLength(6);
    for (const s of goods) { expect(s.lines.map((l) => l.at), s.id).toEqual(CF_PRODUCT_CUTS.map((c) => c.t0)); expect(s.people).toBeUndefined(); }
    const cast = CF_SHOWS.filter((s) => s.kind === 'cast');
    expect(cast).toHaveLength(1);
    expect(cast[0].people).toHaveLength(3);
    for (const p of cast[0].people!) expect(pickableCfModel(p.model), p.model).toBeTruthy();
    // 그대로 의뢰로 보내도 서버가 받음(부르는 말이 그 모델에 맞고 겹치지 않음)
    const b = readCfBrief({ brand: '한줄웨어', industry: cast[0].industry, product: { name: '케이블 니트', use: '' }, event: { what: '', benefit: '', period: '' }, message: '색만 다른 니트', tone: '', place: '', cast: { people: cast[0].people, products: [] } });
    expect(b.ok).toBe(true);
  });
  it('만드는 틀이 아님 = 의뢰의 recipeId 로 보내도 예시로 안 읽힘', () => {
    for (const s of CF_SHOWS) expect(recipeOf(s.id), s.id).toBeNull();
  });
});

describe('C224 모델이 말하는 CF 예시', () => {
  it('예시 모델 = 고를 수 있는 모델이고 그 업종에 어울림 · 파일 2.6MB 아래 · 다섯 id 는 그대로', () => {
    expect(CF_RECIPES.map((r) => r.id)).toEqual(['beauty-kyeolon', 'clinic-thermage', 'fashion-soyo', 'food-ohudam', 'commerce-haru']);
    for (const r of CF_RECIPES) {
      expect(fs.statSync(path.join(DIR, r.sample.file)).size, r.id).toBeLessThan(2.6 * 1024 * 1024);
      if (!r.sample.model) continue;
      expect(pickableCfModel(r.sample.model), r.id).toBeTruthy();
      expect(findCfModel(r.sample.model)!.fits, r.id).toContain(r.industry);
    }
  });
  it('예시 대사 · 이름에 할인 · 효능 0(지킬 수 없는 말) · 브랜드는 모두 한줄', () => {
    for (const r of CF_RECIPES) {
      expect(r.labels.brand, r.id).toMatch(/^한줄/);
      expect(r.sample.lines.join(' ') + r.labels.kind + r.labels.say, r.id).not.toMatch(/할인|무료|%|최고|완치|리프팅|주름|미백/);
    }
  });
  it('예시 모델이 골라진 의뢰 = 서버가 그대로 받음', () => {
    for (const r of CF_RECIPES) {
      const b = readCfBrief({ brand: r.labels.brand, industry: r.industry, product: { name: r.labels.product, use: '' }, event: { what: '', benefit: '', period: '' }, message: r.labels.say, tone: '', place: '', recipeId: r.id, ...(r.sample.model ? { model: r.sample.model } : {}) });
      expect(b.ok, r.id).toBe(true);
      if (b.ok) expect(b.value.model).toBe(r.sample.model);
    }
  });
});
