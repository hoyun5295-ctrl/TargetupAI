/**
 * dm-template-build.ts — 템플릿 DM 만들기 CT(★ 1206 §26-4 0-3 · 라우트 인라인 0)
 *
 * - templateMaterialsOf = 재료 판정 한 곳(견적 · 만들기 · Team 다리 문이 모두 지남) · 칸 표 밖 값 버림 · 거절 = 빠진 칸 · 상품 이름을 담은 400
 * - templateQuoteOf = 견적(문구 쓰기 + (A 포스터) 포스터 생성 · 지금 단가표 항목 그대로 · 새 단가 0)
 * - buildTemplateDm = 블록 줄 채우기 → 포스터(A) → 문구 AI → 머리 · 꼬리 조립(J) → createDm(보통 DM 초안)
 * - templateReleaseBlock = 템플릿 DM 의 발행 잠금 판정 한 곳(꼬리 꼭 칸 J-3 · 지정 명단 C-3) · 템플릿 DM 이 아니면 판정 0
 */
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { randomUUID } from 'crypto';
import { query } from '../../config/database';
import { callAIWithFallback } from '../../services/ai';
import { extractJsonFromAiText } from '../ai-json';
import { checkCredit, runChargedAi } from '../ai-credit';
import { getCreditCost } from '../ai-credit-calc';
import { UserFacingError } from '../http-error';
import { readBrandPage, PageReadError } from '../brand-page-reader';
import { generatePoster, CHANNEL_PRESETS, inappImageLocalPath } from '../image-studio';
import { cutoutOrPhoto } from '../pitch-images';
import { photoPaletteFromPng, logoBackdropFromPng } from '../sales-outreach-media';
import { getOpt080Number } from '../messageUtils';
import { findInventedBenefits, findNewNumbers, claimsInventedEfficacy, EFFICACY_PROMPT_RULES } from '../copy-benefit-detector';
import { composeVoicePrompt } from '../brand-voice-prompt';
import { resolveCopyIntent } from '../copy-content-type';
import { extractProductShot } from '../event-image-extract';
import { createSection, type Section, type SectionType } from './dm-section-registry';
import { DM_SAVE_VERSION_SQL, createDm, extractFlatSectionsFromDm, mapDmSections } from './dm-builder';
import { storeDmImage } from './dm-image-upload';
import { dmImageLocalPath } from './dm-viewer-utils';
import { renderDmViewerHtml } from './dm-viewer';
import { brandFrameOf, frameLabel, frameMissingText, type BrandFrame } from './dm-brand-frame';
import { TPL_BLOCK_FIELDS, isTemplateEmail, EVENT_NOTICE_CTA } from './dm-template-blocks';
import { templateExampleOf } from './dm-template-examples';
import { isTemplateDm, templateBlocksFor, templateWizardFor, templatesFor, templateLabelFor, TEMPLATE_AGES, TEMPLATE_AGE_LABEL, TEMPLATE_INDUSTRY_LABEL, templateIndustryOf, type DmTemplate, type TemplateBlock, type TemplateChannel } from './dm-template-registry';
import { brandBasicOf, brandKitOf, type BrandScope } from '../brand-scope';
import type { DmPublishBlock } from './dm-publish-core';
import { renderEmailSections, extractEmailText } from '../email/email-section-renderer';
import { normalizeEmailDesign, type EmailDesign } from '../email/email-tokens';
import { createEmailCampaign, resolveEmailSender, emailFromMissingError } from '../email-channel';
import { instantTokenOnly } from './dm-interaction-core';

const COPY_SOURCE = 'dm-copy-generate';
const POSTER_SOURCE = 'image-studio-generate';
const PRODUCTS_MIN = 6;
const PRODUCTS_MAX = 10;
const PRIZES_MAX = 7; // 돌림판 칸 8 = 경품 7 + 꽝 1

const bad = (msg: string, code = 'TEMPLATE_MATERIAL', extra: Record<string, unknown> | null = null) => new UserFacingError(400, code, msg, extra);
const str = (v: unknown, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const isHttp = (v: string) => /^https?:\/\/[^\s]+$/i.test(v);
const priceOf = (v: unknown): number | null => {
  const n = Number(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

/** 이 회사 서빙 사진 주소 → 파일 경로(다른 회사 사진 0) */
function ownImagePath(companyId: string, url: string): string | null {
  const p = inappImageLocalPath(url) || dmImageLocalPath(url);
  return p && path.basename(path.dirname(p)) === companyId ? p : null;
}

/**
 * 상품 · 경품 사진 주소 판정 한 곳 — 한줄로가 서빙하는 꼴(절대 · 상대 주소 같은 판정) = 이 회사 사진만 · 그 밖 상대 주소 0 ·
 *   바깥 http(s) 주소(연동 몰 · 쇼핑몰 사진) = 그대로.
 */
function templateImageOk(companyId: string, url: string): boolean {
  if (!url) return false;
  if (inappImageLocalPath(url) || dmImageLocalPath(url)) return !!ownImagePath(companyId, url);
  return isHttp(url);
}

export type TemplateProduct = { name: string; price: number; sale_price: number | null; image: string; url: string; group: string };
export type TemplatePrize = { name: string; count: number; probability: number; image: string };
export type TemplateMaterials = {
  human: Record<string, string>;
  /** A = 고른 카드 하나의 글 · 사진 */
  product?: { name: string; text: string; photoUrl: string; photoPath: string };
  products?: TemplateProduct[];
  prizes?: TemplatePrize[];
  winMode?: 'random' | 'preset_only' | 'mixed';
  entry?: 'anyone' | 'token_only';
  /** ★ 1206 §26-5 C-1 메일 판 C = 알릴 발행 이벤트 DM(짧은 코드 · 기간 = 그 DM 값 · 정지 그림 = 그 DM 의 놀이) */
  eventDm?: LiveTemplateEvent;
};

/** 진행 중 이벤트 = 이벤트 섹션이 있는 그 회사 발행 DM(26-4 갤러리 · 26-5 C-2 고르기 · 메일 C 재료가 같은 읽기) */
const EVENT_TYPES = new Set(['roulette', 'lucky_draw', 'limited_quantity', 'instant_coupon']);
/** token_only = 즉석 놀이 참여 자격이 「받은 링크만」(instantTokenOnly · 메일 C 마법사 사실 한 줄 「직접 넣은 주소는 … 참여할 수 없어요」) */
export type LiveTemplateEvent = { id: string; code: string; title: string; kinds: string[]; period: string; draw_at: string; still: string; token_only: boolean };
/** 메일 알림 블록의 놀이 정지 그림(글자 없는 그림 · 프론트 공개 파일) — 돌림판 · 긁기 · 상자 · 캡슐 = 룰렛 놀이 · 응모 = 추첨 · 그 밖 = 상자 */
const eventStillOf = (ev: any[]): string => {
  const r = ev.find((s) => s.type === 'roulette');
  const game = r ? (['wheel', 'scratch', 'gift', 'capsule'].includes(r.props?.game) ? r.props.game : 'wheel') : ev.some((s) => s.type === 'lucky_draw') ? 'draw' : 'gift';
  return `/templates/event-${game}.png`;
};
export async function liveTemplateEvents(companyId: string, dmId?: string): Promise<LiveTemplateEvent[]> {
  const live = await query(
    `SELECT id, title, short_code, sections, pages, updated_at FROM dm_pages
      WHERE company_id = $1 AND short_code IS NOT NULL AND status = 'published'${dmId ? ' AND id::text = $2' : ''} ORDER BY updated_at DESC LIMIT 30`,
    dmId ? [companyId, dmId] : [companyId],
  );
  return live.rows.flatMap((dm: any) => {
    const secs = extractFlatSectionsFromDm(dm);
    const ev = secs.filter((s: any) => EVENT_TYPES.has(s?.type));
    if (!ev.length) return [];
    const head = secs.find((s: any) => s?.type === 'tpl' && s.props?.block === 'event_head');
    const draw = ev.find((s: any) => s.type === 'lucky_draw');
    return [{ id: String(dm.id), code: String(dm.short_code), title: str(dm.title, 200), kinds: ev.map((s: any) => s.type), period: str(head?.props?.fields?.period, 120), draw_at: str(draw?.props?.draw_at, 40), still: eventStillOf(ev),
      token_only: ev.some((s: any) => s.type === 'roulette' && instantTokenOnly(s.props)) }];
  });
}

/**
 * 재료 판정 한 곳(0-3). input = 마법사 칸 표의 칸 값 + (A) 고른 카드(card_id · card_hash · photo_url) 또는 사진 길(photo_url · product_name).
 * ★ §26-5 A-1 channel = 메일 판 칸 표(templateWizardFor) · 메일 C = 알릴 이벤트 DM(발행 · 이벤트 섹션 · 이 회사)
 */
export async function templateMaterialsOf(companyId: string, tpl: DmTemplate, rawInput: unknown, opts: { materialOnly?: boolean; channel?: TemplateChannel } = {}): Promise<TemplateMaterials> {
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<string, unknown>;
  const channel = opts.channel || 'dm';
  const wizard = templateWizardFor(tpl, channel);
  const human: Record<string, string> = {};
  for (const w of wizard) {
    if (w.step !== 'human') continue;
    const v = str(input[w.id], w.kind === 'long' ? 400 : 120);
    if (w.kind === 'url' && v && !isHttp(v)) throw bad(`${w.label}는 http 또는 https 로 시작하는 주소여야 해요.`, 'TEMPLATE_MATERIAL', { field: w.id });
    if (w.kind === 'price' && v && priceOf(v) === null) throw bad(`${w.label}는 숫자로 넣어 주세요.`, 'TEMPLATE_MATERIAL', { field: w.id });
    if (w.kind === 'date' && v && Number.isNaN(Date.parse(v))) throw bad(`${w.label}는 날짜와 시각으로 넣어 주세요.`, 'TEMPLATE_MATERIAL', { field: w.id });
    if (w.kind === 'choice' && v && w.options && !w.options.includes(v)) throw bad(`${w.label} 값이 맞지 않아요.`, 'TEMPLATE_MATERIAL', { field: w.id });
    // 숫자 칸(가격 · 한정 수량) = 판정을 통과한 양의 정수 글자로 한 번 바꿔 둔다(견적 · 섹션 조립 · 화면이 같은 값)
    if (v) human[w.id] = w.kind === 'price' ? String(priceOf(v)) : v;
  }
  // 마법사 재료 단계 견적(materialOnly) = 사람 칸 빠짐만 아직 안 본다(형식 판정 · 재료 판정은 같음) · 만들기는 늘 전부
  const missing = opts.materialOnly ? [] : wizard.filter((w) => w.required && w.step === 'human' && !human[w.id]).map((w) => w.label);
  if (missing.length) throw bad(`${missing.join(' · ')} 칸을 채워 주세요.`, 'TEMPLATE_MATERIAL', { missing });
  const out: TemplateMaterials = { human };

  if (tpl.branch === 'A') out.product = await productOf(companyId, input);
  if (tpl.branch === 'B') out.products = productsOf(companyId, input.products);
  if (tpl.branch === 'C' && channel === 'email') {
    const id = str(input.event_dm_id, 60);
    const ev = id ? (await liveTemplateEvents(companyId, id))[0] : undefined;
    if (!ev) throw bad('알릴 이벤트 DM 을 골라 주세요. 발행된 이벤트 DM 만 고를 수 있어요.', 'TEMPLATE_EVENT_DM', { missing: ['알릴 이벤트 DM'] });
    out.eventDm = ev;
  } else if (tpl.branch === 'C') {
    const instant = tpl.blocks.some((b) => b.type === 'roulette');
    const winMode = instant ? ((human.win_mode as TemplateMaterials['winMode']) || 'random') : undefined;
    out.prizes = prizesOf(companyId, input.prizes, instant && winMode !== 'preset_only');
    if (instant) {
      out.winMode = winMode;
      // 지정 방식(preset_only · mixed) = 문자 · 메일로 받은 사람만 고정(C-3) · 확률 방식 기본 = 받은 사람만(추천)
      out.entry = winMode !== 'random' ? 'token_only' : (human.entry === 'anyone' ? 'anyone' : 'token_only');
    }
  }
  return out;
}

/** A-1 = 주소 읽기(10분 캐시)에서 고른 카드 하나 · 지문 · 사진 대조 · 읽기 실패면 사진 길(올린 사진 + 상품 이름) */
async function productOf(companyId: string, input: Record<string, unknown>): Promise<NonNullable<TemplateMaterials['product']>> {
  const url = str(input.product_url, 600);
  const photoIn = str(input.photo_url, 600);
  const ownPhoto = photoIn ? ownImagePath(companyId, photoIn) : null;
  if (!url) {
    const name = str(input.product_name, 80);
    if (!ownPhoto || !name) throw bad('상품 주소를 넣거나, 상품 사진과 상품 이름을 올려 주세요.', 'TEMPLATE_MATERIAL', { missing: ['상품 주소'] });
    return { name, text: str(input.product_text, 600), photoUrl: photoIn, photoPath: ownPhoto };
  }
  let read;
  try {
    read = await readBrandPage(companyId, url);
  } catch (e) {
    if (e instanceof PageReadError) throw new UserFacingError(e.status === 400 ? 400 : 422, e.code, `${e.message} 캡처나 상품 사진으로 올려 주세요.`);
    throw e;
  }
  const cardId = str(input.card_id, 80);
  let card = cardId ? read.cards.find((c) => c.id === cardId) : (read.cards.length === 1 ? read.cards[0] : undefined);
  if (cardId && (!card || card.hash !== str(input.card_hash, 120))) throw new UserFacingError(409, 'PAGE_CHANGED', '상품 페이지가 바뀌었어요. 주소를 다시 읽어 주세요.');
  if (!card) {
    if (read.cards.length === 0) throw new UserFacingError(422, 'PAGE_NO_PRODUCT', '상품 정보를 읽지 못했어요. 캡처나 상품 사진으로 올려 주세요.');
    throw bad('읽은 상품이 여럿이에요. 만들 상품 하나를 골라 주세요.', 'CARD_REQUIRED', { cards: read.cards.map((c) => ({ id: c.id, hash: c.hash, title: c.title })) });
  }
  // 사진 = 그 카드의 사진 · 그 카드에 사진이 없으면 올린 사진(이 회사 것)만 · 다른 사진 식별자 = 409
  let photoUrl = card.imageUrl || '';
  if (photoIn && photoIn !== photoUrl) {
    if (!ownPhoto || card.imageUrl) throw new UserFacingError(409, 'PAGE_CHANGED', '상품 페이지가 바뀌었어요. 주소를 다시 읽어 주세요.');
    photoUrl = photoIn;
  }
  const photoPath = photoUrl ? ownImagePath(companyId, photoUrl) : null;
  if (!photoUrl || !photoPath) throw bad('이 상품에 사진이 없어요. 상품 사진을 올려 주세요.', 'PHOTO_REQUIRED');
  return { name: str(card.title, 80), text: [card.text, card.periodRaw].filter(Boolean).join('\n').slice(0, 1200), photoUrl, photoPath };
}

/** B-1-1 = 상품마다 꼭 칸(이름 · 가격 · 사진 · 구매 주소 http · https) · 6 ~ 10 */
function productsOf(companyId: string, raw: unknown): TemplateProduct[] {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length < PRODUCTS_MIN || list.length > PRODUCTS_MAX) throw bad(`상품은 ${PRODUCTS_MIN}개에서 ${PRODUCTS_MAX}개까지 넣어 주세요. 지금 ${list.length}개예요.`, 'TEMPLATE_PRODUCT_COUNT');
  const problems: Array<{ product: string; missing: string[] }> = [];
  const out = list.map((r: any, i: number) => {
    const p: TemplateProduct = {
      name: str(r?.name, 80), price: priceOf(r?.price) || 0, sale_price: priceOf(r?.sale_price),
      image: str(r?.image, 600), url: str(r?.url, 600), group: str(r?.group, 30),
    };
    const miss = [!p.name && '이름', !p.price && '가격', !templateImageOk(companyId, p.image) && '사진', !isHttp(p.url) && '구매 주소'].filter(Boolean) as string[];
    if (miss.length) problems.push({ product: p.name || `${i + 1}번째 상품`, missing: miss });
    return p;
  });
  if (problems.length) throw bad(problems.map((x) => `${x.product}: ${x.missing.join(' · ')}`).join(' / ') + ' 칸을 채워 주세요.', 'TEMPLATE_PRODUCT_FIELDS', { products: problems });
  return out;
}

/** C-4 = 경품 표(이름 · 수량 · (확률 방식) 확률) · 확률 합 ≤ 100(나머지 = 꽝) */
function prizesOf(companyId: string, raw: unknown, needProbability: boolean): TemplatePrize[] {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length === 0) throw bad('경품을 하나 이상 넣어 주세요.', 'TEMPLATE_PRIZES');
  if (list.length > PRIZES_MAX) throw bad(`경품은 ${PRIZES_MAX}개까지 넣을 수 있어요.`, 'TEMPLATE_PRIZES');
  const out = list.map((r: any, i: number) => {
    const name = str(r?.name, 40);
    const count = Math.floor(Number(r?.count));
    const probability = Number(r?.probability);
    if (!name) throw bad(`${i + 1}번째 경품 이름을 넣어 주세요.`, 'TEMPLATE_PRIZES');
    if (!Number.isFinite(count) || count < 1) throw bad(`${name} 수량을 1 이상으로 넣어 주세요.`, 'TEMPLATE_PRIZES');
    if (needProbability && !(Number.isFinite(probability) && probability > 0 && probability <= 100)) throw bad(`${name} 확률을 0 보다 크고 100 이하로 넣어 주세요.`, 'TEMPLATE_PRIZES');
    const image = str(r?.image, 600);
    if (image && !templateImageOk(companyId, image)) throw bad(`${name} 사진은 이 회사에 올린 사진이나 http · https 주소로 넣어 주세요.`, 'TEMPLATE_PRIZES');
    return { name, count, probability: needProbability ? probability : 0, image };
  });
  const sum = out.reduce((a, p) => a + p.probability, 0);
  if (needProbability && sum > 100.0001) throw bad(`경품 확률 합이 ${Math.round(sum * 100) / 100}% 예요. 100% 이하로 맞춰 주세요(나머지 = 꽝).`, 'TEMPLATE_PRIZES');
  return out;
}

/** A-1-1 캡처 읽기 = extractProductShot(그 함수 단가로 누를 때만 차감 · 만들기 견적 밖) → 상품 자리 자르기 → 이 회사 사진 */
export async function readTemplateCapture(companyId: string, userId: string | undefined, imageUrl: unknown): Promise<{ photo_url: string; product_name: string }> {
  const p = ownImagePath(companyId, str(imageUrl, 600));
  if (!p || !fs.existsSync(p)) throw bad('캡처를 먼저 올려 주세요.', 'NO_IMAGE');
  const png = await sharp(fs.readFileSync(p)).rotate().png().toBuffer();
  const shot = await extractProductShot({ image: { media_type: 'image/png', data: png.toString('base64') }, companyId, userId });
  const meta = await sharp(png).metadata();
  const W = meta.width || 0, H = meta.height || 0;
  const left = Math.max(0, Math.floor(shot.box.x * W)), top = Math.max(0, Math.floor(shot.box.y * H));
  const crop = await sharp(png)
    .extract({ left, top, width: Math.max(1, Math.min(W - left, Math.floor(shot.box.w * W))), height: Math.max(1, Math.min(H - top, Math.floor(shot.box.h * H))) })
    .jpeg({ quality: 92 }).toBuffer();
  const saved = storeDmImage(companyId, { buffer: crop, originalName: 'product.jpg', mimetype: 'image/jpeg' });
  if (!saved.ok) throw bad(saved.error, 'NO_IMAGE');
  return { photo_url: saved.url, product_name: shot.name };
}

/** 견적 = 지금 단가표 항목(문구 쓰기 + A 포스터 · 메일 판 = 포스터 0 §26-5 ⑤) */
export function templateQuoteOf(tpl: DmTemplate, channel: TemplateChannel = 'dm'): { copy: number; poster: number; total: number } {
  const copy = getCreditCost(COPY_SOURCE);
  const poster = tpl.posterPrompt && channel === 'dm' ? getCreditCost(POSTER_SOURCE) : 0;
  return { copy, poster, total: copy + poster };
}

/** 갤러리 한 판 = 등록부(채널마다 블록 줄 · 칸 표 · 견적) + 회사 업종 + 진행 중 이벤트 — DM · 메일 갤러리 라우트 · Team 다리 문이 같은 함수 */
export async function templateGalleryOf(scope: BrandScope, channel: TemplateChannel) {
  const basic: any = await brandBasicOf(scope);
  return {
    industry: templateIndustryOf(basic?.industry_code),
    industries: Object.entries(TEMPLATE_INDUSTRY_LABEL).map(([value, label]) => ({ value, label })),
    ages: TEMPLATE_AGES.map((a) => ({ value: a, label: TEMPLATE_AGE_LABEL[a] })),
    templates: templatesFor(channel).map((t) => ({
      key: t.key, branch: t.branch, ...templateLabelFor(t, channel), industry: t.industry, ages: t.ages,
      poster: !!t.posterPrompt && channel === 'dm', wizard: templateWizardFor(t, channel), blocks: templateBlocksFor(t, channel), quote: templateQuoteOf(t, channel),
      example: { brand: templateExampleOf(t).brand, subject: templateExampleOf(t).subject },
    })),
    live_events: await liveTemplateEvents(scope.companyId),
  };
}

/** AI 가 쓰는 글 칸 = 블록 칸 표의 사람 칸 · 사진 · 주소가 아닌 글 칸(머리 · 꼬리 = 회사 정보) */
function aiFieldsOf(blocks: TemplateBlock[]): Array<{ key: string; label: string; long: boolean }> {
  const out: Array<{ key: string; label: string; long: boolean }> = [];
  for (const b of blocks) {
    if (b.type !== 'tpl' || b.block === 'head' || b.block === 'frame') continue;
    // 포스터 첫 화면은 실패하면 사진 첫 화면으로 내려앉는다 = 사진 첫 화면 글 칸도 같이 쓴다
    for (const block of b.block === 'hero_poster' ? ['hero_poster', 'hero_photo'] : [b.block]) {
      for (const f of TPL_BLOCK_FIELDS[block] || []) {
        if (f.human || (f.kind !== 'text' && f.kind !== 'long')) continue;
        out.push({ key: `${block}.${f.id}`, label: f.label, long: f.kind === 'long' });
      }
    }
  }
  return out;
}

function groundOf(m: TemplateMaterials): string {
  return [
    m.product?.name, m.product?.text,
    ...(m.products || []).map((p) => `${p.name} ${p.group}`),
    ...(m.prizes || []).map((p) => p.name),
    m.eventDm?.title, m.eventDm?.period,
    ...Object.values(m.human),
  ].filter(Boolean).join('\n');
}

const COPY_RULES = `주어진 근거 글에 있는 사실만 쓴다.
혜택 · 가격 · 할인율 · 기간 · 수량 · 숫자 · 효능을 새로 만들지 않는다(근거 글에 없는 숫자 0). 과장 낱말(최고 · 역대급 · 보장 · 1위) 0. 이모지 0.
${EFFICACY_PROMPT_RULES}
제목은 짧고 자연스럽게, 설명은 한두 문장.`;
const COPY_SYSTEM = `너는 한국 모바일DM 카피라이터다. ${COPY_RULES} 답은 JSON 객체 하나만(주어진 칸 키 그대로 · 값은 글).`;
/** ★ 1206 §26-5 B 메일 판 = 같은 칸 + 제목 후보 셋 · 미리 보기 글(문구 요청 한 번 · E-2 [제목] · [미리 보기 글] 요지) */
const EMAIL_COPY_SYSTEM = `너는 한국 마케팅 메일 카피라이터다. ${COPY_RULES}
subjects = 메일 제목 후보 셋(무엇을 누구에게 왜 지금 보내는지 한눈에 · 셋은 서로 다른 각도: 상품 · 혜택 · 기한이나 궁금증 · 겹친 느낌표 0 · (광고) 표기는 쓰지 않음 · 받는 분 이름이 필요하면 {{이름}} 하나만).
preheader = 미리 보기 글 한 문장(제목을 되풀이하지 않고 이어 받음 · 혜택이나 행동을 앞에).
답은 JSON 객체 하나만(주어진 칸 키 그대로 · 값은 글 · subjects 는 글 셋의 배열).`;

const EMAIL_SUBJECT_MAX = 3;
const EMAIL_SUBJECT_LEN = 80;   // 편집기 제목 칸 상한(EmailEditScreen Counter max 80) · 마법사 칸도 같은 수
/** B-3 제목 · 미리 보기 글 칸 꼴(서버) — 앞 「(광고)」 버림(표기 = 발송 껍데기 한 곳) · {{이름}} 밖 중괄호가 든 후보 = 버림 */
export function emailCopyLine(v: unknown, max: number): string {
  const t = str(v, max).replace(/^\s*[(\[［（]\s*광고\s*[)\]］）]\s*/, '').trim();
  return /[{}]/.test(t.replace(/\{\{이름\}\}/g, '')) ? '' : t;
}

type CopyOut = { copy: Record<string, string>; flags: Array<{ field: string; text: string }>; subjects: string[]; preheader: string };

/**
 * 문구 AI 한 번 · 점검(지어낸 혜택 · 새 숫자 · 근거 없는 효능)에 걸린 칸은 비움 · 남은 칸이 하나도 없으면 쓸 결과가 아님(차감 0)
 * ★ §26-5 B 메일 판 = 같은 요청에 제목 후보 셋 · 미리 보기 글(B-3 꼴 · 같은 점검 세 함수 E-5 · 걸린 후보 = 버림)
 */
async function writeCopy(companyId: string, userId: string, tpl: DmTemplate, blocks: TemplateBlock[], m: TemplateMaterials, idem: string, channel: TemplateChannel = 'dm'): Promise<CopyOut & { charged: boolean }> {
  const fields = aiFieldsOf(blocks);
  const email = channel === 'email';
  if (fields.length === 0 && !email) return { copy: {}, flags: [], subjects: [], preheader: '', charged: false };
  const ground = groundOf(m);
  const label = templateLabelFor(tpl, channel);
  const user = [
    `[템플릿] ${label.name} · ${label.summary}`,
    `[칸] ${fields.map((f) => `${f.key} = ${f.label}(${f.long ? '한두 문장' : '짧게'})`).join(' / ')}${email ? ' / subjects = 메일 제목 후보 셋 / preheader = 미리 보기 글' : ''}`,
    `[근거 글]\n${ground}`,
  ].join('\n\n');
  const flagged = (v: string) => findInventedBenefits(v, ground).length > 0 || findNewNumbers(v, ground).length > 0 || claimsInventedEfficacy(v, ground);
  const { result, charged } = await runChargedAi({
    companyId, cost: getCreditCost(COPY_SOURCE), source: COPY_SOURCE, createdBy: userId, idempotencyKey: `${idem}:copy`,
    run: async (): Promise<CopyOut> => {
      // 회사 목소리 = 목소리 CT 한 곳(HTML 판 글 = 어미 · 호칭 · 맺음만 · 템플릿 DM · 메일 = 판촉 광고)
      const { system } = await composeVoicePrompt({
        companyId, brandUserId: userId || null, producer: email ? 'email-template-copy' : 'dm-template-copy', mode: 'write', scope: 'tone', kind: resolveCopyIntent({ isAd: true }).kind,
        basePrompt: email ? EMAIL_COPY_SYSTEM : COPY_SYSTEM,
      });
      const text = await callAIWithFallback({ system, userMessage: user, maxTokens: 1500, temperature: 0.6, companyId, userId, source: COPY_SOURCE });
      let parsed: Record<string, unknown> = {};
      try { parsed = extractJsonFromAiText(String(text)) ?? {}; } catch { parsed = {}; }
      const copy: Record<string, string> = {};
      const flags: Array<{ field: string; text: string }> = [];
      for (const f of fields) {
        const v = str(parsed[f.key], f.long ? 160 : 40);
        if (!v) continue;
        if (flagged(v)) { flags.push({ field: f.key, text: v }); continue; }
        copy[f.key] = v;
      }
      const subjects: string[] = [];
      let preheader = '';
      if (email) {
        for (const raw of Array.isArray(parsed.subjects) ? parsed.subjects : []) {
          const v = emailCopyLine(raw, EMAIL_SUBJECT_LEN);
          if (!v || subjects.length >= EMAIL_SUBJECT_MAX) continue;
          if (flagged(v)) { flags.push({ field: 'subject', text: v }); continue; }
          subjects.push(v);
        }
        const ph = emailCopyLine(parsed.preheader, 90);   // 편집기 미리 보기 글 칸 상한 = 90
        if (ph && flagged(ph)) flags.push({ field: 'preheader', text: ph });
        else preheader = ph;
      }
      return { copy, flags, subjects, preheader };
    },
    accept: (x) => Object.keys(x.copy).length > 0 || x.subjects.length > 0,
  });
  if (Object.keys(result.copy).length === 0 && result.subjects.length === 0) throw new UserFacingError(502, 'TEMPLATE_COPY_FAILED', '문구를 쓰지 못했어요. 차감은 없어요. 잠시 후 다시 시도해 주세요.');
  return { ...result, charged };
}

/** A-2 첫 화면 포스터 · 실패(잔액 부족 포함 · 문구는 이미 정산됨) = null(사진 첫 화면으로 내려앉음 · 포스터 몫 차감 0) */
async function makePoster(companyId: string, userId: string, tpl: DmTemplate, photoPng: Buffer, bg: string, idem: string): Promise<{ url: string; charged: boolean } | null> {
  if (!tpl.posterPrompt) return null;
  try {
    const cut = await cutoutOrPhoto(photoPng, companyId);
    const { result, charged } = await runChargedAi({
      companyId, cost: getCreditCost(POSTER_SOURCE), source: POSTER_SOURCE, createdBy: userId, idempotencyKey: `${idem}:poster`,
      run: async () => {
        const g = await generatePoster(`${tpl.posterPrompt} 바탕 색감 = ${bg} 계열.`, CHANNEL_PRESETS['use-dm'], { base64: cut.buffer.toString('base64'), mime: 'image/png' });
        const jpg = await sharp(Buffer.from(g.base64, 'base64')).jpeg({ quality: 90 }).toBuffer();
        const saved = storeDmImage(companyId, { buffer: jpg, originalName: 'poster.jpg', mimetype: 'image/jpeg' });
        return saved.ok ? saved.url : '';
      },
      accept: (u) => !!u,
    });
    return result ? { url: result, charged } : null;
  } catch (e: any) {
    console.warn('[템플릿 DM] 포스터 실패 → 사진 첫 화면:', e?.message);
    return null;
  }
}

/** A-3 디테일 컷 = 같은 사진에서 자름 · ponytail: 자리 = 고정 셋(가운데 · 왼쪽 위 · 오른쪽 아래) · 특징 글과 사진을 함께 읽는 AI 자리 고르기 = 다음 */
async function detailCuts(companyId: string, photo: Buffer): Promise<string[]> {
  const meta = await sharp(photo).metadata();
  const w = meta.width || 0, h = meta.height || 0;
  if (w < 200 || h < 200) return [];
  const boxes = [[0.2, 0.2], [0, 0], [0.4, 0.4]];
  const out: string[] = [];
  for (const [x, y] of boxes) {
    const buf = await sharp(photo).extract({ left: Math.floor(w * x), top: Math.floor(h * y), width: Math.floor(w * 0.6), height: Math.floor(h * 0.6) }).resize({ width: 900, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const saved = storeDmImage(companyId, { buffer: buf, originalName: 'detail.jpg', mimetype: 'image/jpeg' });
    if (saved.ok) out.push(saved.url);
  }
  return out;
}

/** 머리 · 꼬리 칸 = 그 회사 저장값(J) · 로고 바탕 판정 = 귀퉁이 화소(J-4) */
async function frameFieldsOf(companyId: string, userId: string | null, frame: BrandFrame): Promise<{ head: Record<string, unknown>; frame: Record<string, unknown> }> {
  let backdrop: string | null = null;
  const logoPath = frame.logo_url ? ownImagePath(companyId, frame.logo_url) : null;
  if (logoPath && fs.existsSync(logoPath)) {
    try { backdrop = logoBackdropFromPng(await sharp(fs.readFileSync(logoPath)).png().toBuffer()); } catch { backdrop = null; }
  }
  const opt080 = await getOpt080Number(userId, companyId);
  return {
    head: { logo_url: frame.logo_url, brand_name: frame.brand_name, website: frame.website, ...(backdrop ? { logo_backdrop: backdrop } : {}) },
    frame: { ...frame, ...(backdrop ? { logo_backdrop: backdrop } : {}), opt080 },
  };
}

/**
 * 만들기 = 견적 총액 확인(모자람 = 아무것도 안 함) → 문구 AI(실패 = 차감 0 · 끝) → 포스터(A · 실패 = 사진 첫 화면 · 포스터 몫 0) → 머리 · 꼬리 조립 → createDm(보통 DM 초안 · template_id = 등록부 키).
 * idempotencyToken = 같은 시도 재요청이 같은 차감 키를 쓴다(같은 토큰 두 번 = 한 번 차감).
 */
export async function buildTemplateDm(input: {
  companyId: string; userId: string; tpl: DmTemplate; materials: TemplateMaterials; age?: 'base' | 'senior'; idempotencyToken?: string;
}): Promise<{ dm: any; charged: { copy: boolean; poster: boolean }; posterFallback: boolean; copyFlags: Array<{ field: string; text: string }>; presetSectionId: string | null }> {
  const { companyId, userId, tpl, materials: m } = input;
  const idem = `dm-template:${companyId}:${input.idempotencyToken || randomUUID()}`;
  const age = input.age === 'senior' || (!input.age && tpl.ages.length === 1 && tpl.ages[0] === '50s_plus') ? 'senior' : 'base';
  // 견적 총액 = 작업 전에 확인(문구만 내고 포스터에서 멈추는 일 0)
  await checkCredit(companyId, templateQuoteOf(tpl).total, COPY_SOURCE);

  // 사진 · 팔레트
  let photoPng: Buffer | null = null;
  let palette: Record<string, string> | undefined;
  if (m.product) {
    photoPng = await sharp(fs.readFileSync(m.product.photoPath)).png().toBuffer();
    const pal = photoPaletteFromPng(photoPng);
    palette = pal ? { ...pal } : undefined;
  }
  // 문구 먼저(못 씀 = 던짐 · 아무것도 차감되지 않은 채 끝) → 포스터(A)
  const { copy, flags, charged: copyCharged } = await writeCopy(companyId, userId, tpl, tpl.blocks, m, idem);
  const poster = photoPng ? await makePoster(companyId, userId, tpl, photoPng, palette?.bg || '#ffffff', idem) : null;
  const posterFallback = !!tpl.posterPrompt && !poster;
  const cuts = photoPng ? await detailCuts(companyId, photoPng) : [];
  const { frame } = await brandFrameOf({ companyId, userId });
  const ff = await frameFieldsOf(companyId, userId, frame);
  const sections = assembleTemplateSections(tpl, tpl.blocks, { m, copy, posterUrl: poster?.url || null, cuts, palette, age, frame, ff });
  const ai = (block: string, id: string) => copy[`${block}.${id}`] || '';
  const h = m.human;

  const title = (ai('hero_photo', 'title') || ai('products', 'title') || ai('event_head', 'title') || m.product?.name || h.title_hint || tpl.name).slice(0, 80);
  const dm = await createDm(companyId, userId, {
    title, sections, layout_mode: 'scroll', template_id: tpl.key, approval_status: 'draft', ai_prompt: `템플릿 ${tpl.name}`,
  } as any);
  // 지정 명단 섹션 = 마법사가 같은 창에서 명단을 그 섹션으로 올린다(C-2)
  const presetSectionId = presetSectionsOf(sections)[0]?.id ?? null;
  return { dm, charged: { copy: copyCharged, poster: !!poster?.charged }, posterFallback, copyFlags: flags, presetSectionId };
}

/** 지정 명단 섹션 가운데 그 회사 명단이 아직 없는 섹션(발행 관문) · dm_winners.section_id = uuid 칸이라 글자로 견준다 */
export async function presetSectionsLacking(companyId: string, dmId: string, sections: any[]): Promise<any[]> {
  const presetSecs = presetSectionsOf(sections);
  if (!presetSecs.length) return [];
  const r = await query(
    `SELECT DISTINCT section_id::text AS section_id FROM dm_winners WHERE company_id = $1 AND campaign_id = $2 AND win_method = 'preset' AND section_id::text = ANY($3::text[])`,
    [companyId, dmId, presetSecs.map((s: any) => String(s.id))],
  );
  const has = new Set(r.rows.map((x: any) => String(x.section_id)));
  return presetSecs.filter((s: any) => !has.has(String(s.id)));
}

/** 지정 명단 섹션 판정 한 곳(만들기 결과 · 발행 관문) = 즉석 놀이 preset_only · mixed + 응모 추첨 엑셀 지정(draw_mode preset) */
export function presetSectionsOf(sections: any[]): any[] {
  return sections.filter((s: any) => (s?.type === 'roulette' && (s.props?.win_mode === 'preset_only' || s.props?.win_mode === 'mixed')) || (s?.type === 'lucky_draw' && s.props?.draw_mode === 'preset'));
}

/** B-4 제목 끝값 한 곳 = 남은 첫 후보 → 머리 글 칸 값(사진 머리 · 상품 모음 · 이벤트 알림) → 캠페인 이름 · 빈 제목 0 */
export function templateEmailSubject(subjects: string[], sections: Section[], name: string): string {
  const head = (sections.find((s: any) => s.type === 'tpl' && ['hero_photo', 'products', 'event_notice'].includes(s.props?.block)) as any)?.props?.fields?.title;
  return (subjects[0] || str(head, EMAIL_SUBJECT_LEN) || name).slice(0, EMAIL_SUBJECT_LEN);
}

/**
 * Team 판 덮어쓰기(B-1 · B-2) — 고른 제목 = B-3 꼴로 맨 앞 후보(꼴 밖 = 문구 AI 후보) · 끝값 = templateEmailSubject ·
 *   미리 보기 글 = 칸이 없으면(undefined · null) 문구 AI 값 · 있으면 B-3 꼴(빈 글 = 마케터가 비움)
 */
export function templateEmailCopyOf(picked: { subject?: unknown; preheader?: unknown }, ai: { subjects: string[]; preheader: string }, sections: Section[], name: string): { subject: string; preheader: string } {
  const first = emailCopyLine(picked.subject, EMAIL_SUBJECT_LEN);
  return {
    subject: templateEmailSubject(first ? [first, ...ai.subjects] : ai.subjects, sections, name),
    preheader: picked.preheader === undefined || picked.preheader === null ? ai.preheader : emailCopyLine(picked.preheader, 90),
  };
}

/**
 * ★ 1206 §26-5 A-1 메일 판 만들기 =메일 블록 줄 채우기 → 문구 AI(칸 + 제목 셋 + 미리 보기 글 한 번) → 머리 · 꼬리(J · 메일 줄) → 지금 캠페인 만들기(createEmailCampaign).
 *   포스터 0(⑤) · 광고 메일(⑦ (광고) 표기 · 법정 꼬리 = 발송 껍데기) · 미리 보기 글 = design.preheader(B-2).
 *   B-4 제목 끝값 = 남은 첫 후보 → 머리 글 칸 값 → 캠페인 이름(템플릿 이름 + 만든 날 · 늘 값 있음).
 *   보내는 주소 없음 = 차감 앞 409(지금 캠페인 만들기 길과 같은 판정 · 걷고 나서 실패 0).
 */
export async function buildTemplateEmail(input: {
  companyId: string; userId: string; tpl: DmTemplate; materials: TemplateMaterials; age?: 'base' | 'senior'; idempotencyToken?: string;
  /** B-1 · B-2 Team 판 = 서윤 후보 중 마케터가 고른 · 고친 제목 · 미리 보기 글(B-3 꼴만 · 없으면 문구 AI 값) */
  subject?: unknown; preheader?: unknown;
}): Promise<{ campaign: any; charged: { copy: boolean; poster: false }; copyFlags: Array<{ field: string; text: string }>; subjects: string[]; preheader: string }> {
  const { companyId, userId, tpl, materials: m } = input;
  if (!(await resolveEmailSender(companyId, null)).email) throw emailFromMissingError();
  const idem = `email-template:${companyId}:${input.idempotencyToken || randomUUID()}`;
  const age = input.age === 'senior' || (!input.age && tpl.ages.length === 1 && tpl.ages[0] === '50s_plus') ? 'senior' : 'base';
  const blocks = templateBlocksFor(tpl, 'email');

  let photoPng: Buffer | null = null;
  let palette: Record<string, string> | undefined;
  if (m.product) {
    photoPng = await sharp(fs.readFileSync(m.product.photoPath)).png().toBuffer();
    const pal = photoPaletteFromPng(photoPng);
    palette = pal ? { ...pal } : undefined;
  }
  const cuts = photoPng ? await detailCuts(companyId, photoPng) : [];
  const { copy, flags, subjects, preheader, charged } = await writeCopy(companyId, userId, tpl, blocks, m, idem, 'email');
  const { frame } = await brandFrameOf({ companyId, userId });
  const ff = await frameFieldsOf(companyId, userId, frame);
  const sections = assembleTemplateSections(tpl, blocks, { m, copy, posterUrl: null, cuts, palette, age, frame, ff });

  const name = `${templateLabelFor(tpl, 'email').name} ${new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)}`;
  const { subject, preheader: usedPreheader } = templateEmailCopyOf(input, { subjects, preheader }, sections, name);
  const design = normalizeEmailDesign({ preheader: usedPreheader });
  const brandKit = await brandKitOf({ companyId, userId });
  const campaign = await createEmailCampaign({
    companyId, createdBy: userId, name, subject,
    htmlBody: renderEmailSections(sections, { brandKit, design, publicBase: process.env.PUBLIC_BASE_URL }),
    textBody: extractEmailText(sections),
    isAd: true, aiGenerated: true, sections, design,
  });
  return { campaign, charged: { copy: charged, poster: false }, copyFlags: flags, subjects, preheader: usedPreheader };
}

type AssembleCtx = {
  m: TemplateMaterials; copy: Record<string, string>; posterUrl: string | null; cuts: string[];
  palette?: Record<string, string>; age: 'base' | 'senior'; frame: BrandFrame; ff: { head: Record<string, unknown>; frame: Record<string, unknown> };
};

/** 블록 줄 → 섹션(만들기 · 갤러리 미리보기가 같은 함수 · 순수 = DB · AI 0) · blocks = 채널 판 블록 줄(templateBlocksFor) */
function assembleTemplateSections(tpl: DmTemplate, blocks: TemplateBlock[], c: AssembleCtx): Section[] {
  const { m, copy, cuts, palette, age, frame, ff } = c;
  const poster = c.posterUrl ? { url: c.posterUrl } : null;
  const h = m.human;
  const ai = (block: string, id: string) => copy[`${block}.${id}`] || '';
  const sections: Section[] = [];
  const push = (type: SectionType, props: Record<string, unknown>) => sections.push(createSection(type, `${type}-${randomUUID().slice(0, 8)}`, sections.length, props as any));
  const tplProps = (block: string, fields: Record<string, unknown>) => ({ block, age, ...(palette ? { palette } : {}), fields });
  const ctaUrl = h.cta_url || frame.website || '';

  for (const b of blocks) {
    if (b.type === 'tpl') {
      let block = b.block;
      if (block === 'hero_poster' && !poster) block = 'hero_photo'; // 포스터 실패 = 사진 첫 화면
      const base: Record<string, unknown> = { ...(b.fields || {}) };
      const fieldsByBlock: Record<string, () => Record<string, unknown>> = {
        head: () => ff.head,
        frame: () => ff.frame,
        hero_poster: () => ({
          image: poster?.url, title: m.product?.name, price: h.price, sale_price: h.sale_price, benefit: h.benefit, period: h.period,
          cta_label: ai('hero_poster', 'cta_label') || '자세히 보기', cta_url: ctaUrl,
        }),
        hero_photo: () => ({
          image: m.product?.photoUrl, eyebrow: ai('hero_photo', 'eyebrow'), title: ai('hero_photo', 'title') || m.product?.name,
          subtitle: ai('hero_photo', 'subtitle'), price: h.price, sale_price: h.sale_price, benefit: h.benefit, period: h.period,
          cta_label: ai('hero_photo', 'cta_label') || ai('hero_poster', 'cta_label') || '자세히 보기', cta_url: ctaUrl,
        }),
        features: () => ({
          title: ai('features', 'title'),
          ...Object.fromEntries([1, 2, 3].flatMap((n) => [[`f${n}_title`, ai('features', `f${n}_title`)], [`f${n}_line`, ai('features', `f${n}_line`)], [`f${n}_image`, cuts[n - 1] || '']])),
        }),
        steps: () => ({ title: ai('steps', 'title'), ...Object.fromEntries([1, 2, 3].flatMap((n) => [[`s${n}_title`, ai('steps', `s${n}_title`)], [`s${n}_line`, ai('steps', `s${n}_line`)]])) }),
        gallery: () => ({ title: ai('gallery', 'title'), subtitle: ai('gallery', 'subtitle'), images: [m.product?.photoUrl, ...cuts].filter(Boolean) }),
        products: () => ({ ...base, items: m.products, title: ai('products', 'title') || h.title_hint, subtitle: ai('products', 'subtitle'), benefit: h.benefit, ends_at: h.ends_at, mood_image: m.products?.[0]?.image }),
        cta: () => ({ benefit: h.benefit, period: h.period, cta_label: ctaUrl ? (ai('cta', 'cta_label') || (tpl.branch === 'B' ? '전체 상품 보기' : '지금 보러 가기')) : '', cta_url: ctaUrl }),
        event_head: () => ({ title: ai('event_head', 'title'), subtitle: ai('event_head', 'subtitle'), period: h.period, prizes: (m.prizes || []).map((p) => ({ name: p.name, count: p.count, image: p.image })) }),
        // §26-5 C-1 = 연결 DM(아이디 · 만들 때 짧은 코드) · 기간 = 그 DM 값 · 정지 그림 = 그 DM 의 놀이 · 확률 · 수량 = 싣지 않음
        event_notice: () => ({
          event_dm_id: m.eventDm?.id, event_dm_code: m.eventDm?.code, image: m.eventDm?.still,
          title: ai('event_notice', 'title') || m.eventDm?.title, subtitle: ai('event_notice', 'subtitle'), period: m.eventDm?.period,
          cta_label: ai('event_notice', 'cta_label') || EVENT_NOTICE_CTA,
        }),
      };
      push('tpl', tplProps(block, { ...base, ...(fieldsByBlock[block]?.() || {}) }));
      continue;
    }
    const extra = (b.props || {}) as Record<string, unknown>;
    if (b.type === 'roulette') {
      const prizes = m.prizes || [];
      const prizeSum = prizes.reduce((a, p) => a + p.probability, 0);
      const segments = prizes.map((p, i) => ({ id: String(i + 1), label: p.name, probability: p.probability / 100, reward_description: p.name, prize_count: p.count }));
      if (m.winMode === 'preset_only' || prizeSum < 100) segments.push({ id: String(prizes.length + 1), label: '다음 기회에', probability: m.winMode === 'preset_only' ? 1 : (100 - prizeSum) / 100 } as any);
      push('roulette', { ...extra, segments, win_mode: m.winMode, entry: m.entry });
    } else if (b.type === 'lucky_draw') {
      push('lucky_draw', { ...extra, title: ai('event_head', 'title') || '응모하기', draw_at: h.draw_at, prizes: (m.prizes || []).map((p, i) => ({ rank: i + 1, name: p.name, count: p.count })), ...(h.draw_mode === 'preset' ? { draw_mode: 'preset' } : {}) });
    } else if (b.type === 'countdown') {
      push('countdown', { ...extra, end_datetime: h.ends_at || '' });
    } else if (b.type === 'store_info') {
      push('store_info', { ...extra, address: h.store_address, phone: frame.cs_phone, website: frame.website, business_hours: frame.cs_hours });
    } else if (b.type === 'limited_quantity') {
      push('limited_quantity', { ...extra, title: m.product?.name || ai('hero_photo', 'title'), total_quantity: Number(h.total_quantity) });
    }
  }
  return sections;
}

/**
 * 갤러리 카드 · 템플릿 창 미리보기(0-1) = 만들기와 같은 섹션 조립 + 공개 뷰어 렌더 · 글 · 사진 = 예시 브랜드(templateExampleOf · ★1208 C180 §3) · 꼬리 사업자 칸 = ○○.
 * ★ §26-5 F 메일 판 = 같은 예시 + 메일 블록 줄 · 메일 렌더(폭 600 · 예시 이벤트 DM = 시험 링크)
 */
export function templatePreviewHtml(tpl: DmTemplate, age: 'base' | 'senior', channel: TemplateChannel = 'dm'): string {
  const ex = templateExampleOf(tpl);
  const m: TemplateMaterials = {
    human: ex.human,
    product: { name: ex.product.name, text: '', photoUrl: ex.product.photo, photoPath: '' },
    products: ex.products,
    prizes: ex.prizes,
    winMode: 'random',
    entry: 'token_only',
    eventDm: { id: 'sample', code: 'sample', title: ex.eventDm.title, kinds: ['roulette'], period: ex.eventDm.period, draw_at: '', still: ex.eventDm.still, token_only: true },
  };
  const frame = { brand_name: ex.brand, company_name: '○○ 주식회사', ceo_name: '○○○', business_number: '000-00-00000', address: '○○시 ○○구 ○○로 00', cs_phone: '0000-0000' } as BrandFrame;
  const sections = assembleTemplateSections(tpl, templateBlocksFor(tpl, channel), { m, copy: ex.copy, posterUrl: null, cuts: ex.cuts, age, frame, ff: { head: { brand_name: frame.brand_name }, frame: { ...frame } } });
  if (channel === 'email') return renderEmailSections(sections, { brandKit: null, design: null, publicBase: process.env.PUBLIC_BASE_URL });
  return renderDmViewerHtml({ id: 'template-preview', title: tpl.name, layout_mode: 'scroll', sections }, '/api/dm/v');
}

/** 머리 · 꼬리 블록을 지금 회사 정보로 맞춘 섹션(만든 뒤 저장한 회사 정보가 발행물 · 발송 메일에 들어가게) · 바뀐 것이 없으면 같은 배열 */
/** opt080UserId = 080 번호를 고를 계정(기본 = 범위 계정 · 메일 발송 엔진은 지금처럼 회사 번호 = null) */
export async function syncTemplateFrame(scope: BrandScope, sections: any[], frame?: BrandFrame, opt080UserId: string | null = scope.userId): Promise<any[]> {
  if (!sections.some((s: any) => s?.type === 'tpl' && (s.props?.block === 'head' || s.props?.block === 'frame'))) return sections;
  const ff = await frameFieldsOf(scope.companyId, opt080UserId, frame || (await brandFrameOf(scope)).frame);
  let changed = false;
  const next = sections.map((s: any) => {
    if (s?.type !== 'tpl' || (s.props?.block !== 'head' && s.props?.block !== 'frame')) return s;
    const want = { ...(s.props.fields || {}), ...(s.props.block === 'head' ? ff.head : ff.frame) };
    if (JSON.stringify(want) === JSON.stringify(s.props.fields || {})) return s;
    changed = true;
    return { ...s, props: { ...s.props, fields: want } };
  });
  return changed ? next : sections;
}

/** 템플릿 메일의 저장 HTML · 평문 = 보낼 때와 같은 머리 · 꼬리(★ 2026-12-24 C207 D9 · 받아 보기 · HTML 저장) · 템플릿 메일이 아니거나 바뀐 것이 없으면 저장값 그대로 */
export async function templateEmailNow<T extends { sections: unknown; htmlBody: string; textBody: string | null; design: EmailDesign | null; createdBy?: string | null }>(companyId: string, campaign: T): Promise<T> {
  if (!isTemplateEmail(campaign.sections)) return campaign;
  const scope: BrandScope = { companyId, userId: campaign.createdBy ?? null };
  const saved = campaign.sections as Section[];
  const sections = (await syncTemplateFrame(scope, saved, undefined, null)) as Section[];
  if (sections === saved) return campaign;
  const brandKit = await brandKitOf(scope);
  return { ...campaign, htmlBody: renderEmailSections(sections, { brandKit, design: campaign.design, publicBase: process.env.PUBLIC_BASE_URL }), textBody: extractEmailText(sections) };
}

/** 이벤트 알림 블록의 연결 DM(§26-5 C-1) — 그 회사 발행 DM 이고 지금 짧은 코드가 블록 코드와 같아야 함 */
async function eventNoticeBlock(companyId: string, sections: any[]): Promise<DmPublishBlock | null> {
  const notices = sections.filter((s: any) => s?.type === 'tpl' && s.props?.block === 'event_notice');
  for (const n of notices) {
    const id = String(n.props?.fields?.event_dm_id || ''), code = String(n.props?.fields?.event_dm_code || '');
    const r = id ? await query(`SELECT short_code FROM dm_pages WHERE id::text = $1 AND company_id = $2 AND status = 'published' AND short_code IS NOT NULL LIMIT 1`, [id, companyId]) : { rows: [] as any[] };
    if (!r.rows.length || String(r.rows[0].short_code) !== code) {
      return { status: 400, code: 'TEMPLATE_EVENT_DM', error: '알리는 이벤트 DM 이 발행 중이 아니에요. 이벤트 DM 을 다시 발행하거나 다른 이벤트로 메일을 다시 만들어 주세요.', items: [{ area: '이벤트 알림', message: '이벤트 DM 발행 중 아님' }] };
    }
  }
  return null;
}

/**
 * 템플릿 발행 · 발송 잠금 한 곳(J-3 · C-3 · §26-5 D-1) · 템플릿 DM · 템플릿 메일이 아니면 null(지금 DM · 메일 판정 0).
 * DM = 꼬리 꼭 칸 · 지정 명단 · 잠금이 없으면 머리 · 꼬리 블록을 지금 회사 정보로 맞춘다(같으면 쓰기 0).
 * 메일 = 꼬리 꼭 칸 · 알림 블록의 이벤트 DM(발행 중 · 같은 코드) · 머리 · 꼬리 맞춤 = 발송 엔진이 보낼 때(syncTemplateFrame).
 */
export async function templateReleaseBlock(scope: BrandScope, channel: 'dm' | 'email', draft: any): Promise<DmPublishBlock | null> {
  if (channel === 'email' ? !isTemplateEmail(draft?.sections) : (!draft || !isTemplateDm(draft.template_id))) return null;
  const { companyId } = scope;   // ★ 2026-12-16 C190 범위 = 그 일감의 작성자(부르는 쪽이 DM · 캠페인 created_by 로 넘긴다)
  const dm = draft;
  const { frame, missing, legal_source } = await brandFrameOf(scope);
  if (missing.length) {
    const names = missing.map(frameLabel);
    return { status: 400, code: 'TEMPLATE_FRAME_MISSING', error: frameMissingText(missing, legal_source, channel), items: names.map((n) => ({ area: '머리 · 꼬리', message: `${n} 없음` })) };
  }
  if (channel === 'email') return eventNoticeBlock(companyId, draft.sections as any[]);
  const lack = await presetSectionsLacking(companyId, String(dm.id), extractFlatSectionsFromDm(dm));
  if (lack.length) {
    const why = lack.some((s: any) => s.type === 'roulette') ? '명단 고객에게 먼저 보내야 그 몫이 지켜져요.' : '올린 명단의 고객이 당첨자가 돼요.';
    return { status: 400, code: 'PRESET_LIST_MISSING', error: `당첨자 명단을 올려 주세요. ${why}`, items: [{ area: '추첨 이벤트', message: '당첨자 명단 없음' }] };
  }
  // ★ 2026-12-24 C207 — 고객 화면이 읽는 자리(편집한 DM = pages · 그 밖 = sections)를 맞추고 sections 사본도 같은 값으로(옛: sections 만 맞춰 편집한 DM 은 빈 꼬리로 나갔다)
  //   쓰기 = 읽은 판 그대로일 때만. 그 사이 다른 창이 저장했으면 덮지 않고 멈춘다(다시 누르면 새 본문이 위 검사를 처음부터 받는다)
  const flat = extractFlatSectionsFromDm(dm);
  const next = await syncTemplateFrame(scope, flat, frame);
  if (next === flat) return null;
  let i = 0;
  const at = mapDmSections(dm, () => next[i++]);
  const pages = at?.column === 'pages' ? JSON.stringify(at.value) : null;
  const r = await query(`UPDATE dm_pages SET sections = $1::jsonb, pages = COALESCE($4::jsonb, pages), updated_at = NOW() WHERE id = $2 AND company_id = $3 AND ${DM_SAVE_VERSION_SQL} = $5`,
    [JSON.stringify(next), dm.id, companyId, pages, dm.save_version]);
  return r.rowCount ? null : { status: 400, code: 'DM_SAVING', error: '방금 다른 창에서 이 DM을 저장했어요. 한 번 더 눌러 주세요.', items: [] };
}
