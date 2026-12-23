/**
 * ★ 2026-12-03 업종 제안 페이지 틀(설계서 docs/2026-12-03-pitch-template-design.md §3-1 · §3-2 · §6)
 *   틀 다섯 = 화장품 · 의류 · 요식업 · 커머스 · 피부과 · 업체마다 바뀌는 것 = 업체 이름 + 이미지 칸(+ 칸 아래 제품명) 뿐.
 *   기대값 = Harold 1203 원문의 필수 네 묶음 낱말 · 설계서의 쪽 순서 · 금지 글자 목록.
 */
import { describe, it, expect } from 'vitest';
import {
  PITCH_TEMPLATES, PITCH_TEMPLATE_KEYS, PITCH_PAGE_KINDS, pitchTemplateOf, pitchCompanyText, renderPitchHtml, pitchVisibleText,
  type PitchTemplateKey,
} from '../pitch-template';
import { hasBenefitPattern } from '../image-studio';
import { pitchCfOf } from '../pitch-cf';
import { claimsEfficacy } from '../copy-benefit-detector';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function fullInput(key: PitchTemplateKey, company: string, img = PNG, prefix = '제품') {
  const t = PITCH_TEMPLATES[key];
  return {
    template: key,
    company,
    products: Array.from({ length: t.productCount }, (_, i) => `${prefix} ${i + 1}`),
    images: Object.fromEntries(t.slots.map((s) => [s.id, img])),
  };
}

describe('틀 다섯 · 필요한 제품 수', () => {
  it('틀 = 화장품 · 의류 · 요식업 · 커머스 · 피부과', () => {
    expect([...PITCH_TEMPLATE_KEYS].sort()).toEqual(['beauty', 'commerce', 'derma', 'fashion', 'food']);
    expect(PITCH_TEMPLATES.beauty.label).toBe('화장품');
    expect(pitchTemplateOf('nope')).toBeNull();
    expect(pitchTemplateOf('beauty')?.key).toBe('beauty');
  });
  it('칸마다 제품 순번은 0 ~ N-1 · 모든 제품이 한 칸 이상에 쓰인다 · 칸 id 는 틀 안에서 하나', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const t = PITCH_TEMPLATES[key];
      expect(t.productCount).toBeGreaterThanOrEqual(4);
      const used = new Set(t.slots.map((s) => s.product));
      for (let i = 0; i < t.productCount; i++) expect(used.has(i)).toBe(true);
      for (const s of t.slots) expect(s.product).toBeLessThan(t.productCount);
      expect(new Set(t.slots.map((s) => s.id)).size).toBe(t.slots.length);
      for (const role of ['poster', 'dm_hero', 'dm_card', 'mail_hero', 'mail_block'] as const) {
        expect(t.slots.some((s) => s.role === role)).toBe(true);
      }
    }
  });
  it('포스터 칸 글자 = 고정 · 혜택 꼴 0 · 효능 단정 0 · 업체 사실 자리 0', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      for (const s of PITCH_TEMPLATES[key].slots.filter((x) => x.kind === 'poster')) {
        const txt = [s.texts?.label, s.texts?.title, s.texts?.subtitle].join(' ');
        expect(s.texts?.title).toBeTruthy();
        expect(hasBenefitPattern(txt)).toBe(false);
        expect(claimsEfficacy(txt)).toBe(false);
      }
    }
  });
});

describe('업체 이름 = pitchCompanyText 한 함수', () => {
  it('앞뒤 공백 정리 · 1 ~ 20자 · 꺾쇠 · 따옴표는 글자로', () => {
    expect(pitchCompanyText('  시세이도 ')).toBe('시세이도');
    expect(pitchCompanyText('A&B <톤28>')).toBe('A&amp;B &lt;톤28&gt;');
    expect(pitchCompanyText('"아이소이\'')).toBe('&quot;아이소이&#39;');
    expect(pitchCompanyText('가'.repeat(20))).toBe('가'.repeat(20));
  });
  it('빈 이름 · 21자 · 줄바꿈 · 제어 문자 · 글자 아님 = null', () => {
    for (const bad of ['', '   ', '가'.repeat(21), '시세\n이도', '톤\u000728', null, undefined, 3]) expect(pitchCompanyText(bad)).toBeNull();
  });
  it('렌더에 든 이름 자리는 전부 이스케이프된 그 글자', () => {
    const html = renderPitchHtml(fullInput('beauty', '<b>"미구하라"</b>'));
    expect(html).not.toContain('<b>"미구하라"</b>');
    expect(html).toContain('&lt;b&gt;&quot;미구하라&quot;&lt;/b&gt;');
    expect(() => renderPitchHtml(fullInput('beauty', '줄\n바꿈'))).toThrow();
  });
  it('제품명도 글자로만 들어간다', () => {
    const input = fullInput('fashion', '시험 의류');
    input.products[PITCH_TEMPLATES.fashion.slots.find((s) => s.role === 'dm_card')!.product] = '<script>alert(1)</script>';
    const html = renderPitchHtml(input);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});

describe('필수 네 묶음 · 쪽 틀(다섯 틀 같은 꼴)', () => {
  const MUST = ['싱크 에이전트', 'Excel', '대행발송', '대행캠페인', '캠페인제안', '모바일컨텐츠제작', '영상', 'DM', '이메일', '바이럴', '한줄로AI', 'Team 한줄로', '전담마케터'];
  it('틀 다섯 × (칸 다 참 · 미리보기 빈 칸) 렌더의 보이는 글자에 필수 낱말이 다 있다', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const full = pitchVisibleText(renderPitchHtml(fullInput(key, '시험 업체')));
      const empty = pitchVisibleText(renderPitchHtml({ ...fullInput(key, '시험 업체'), images: {}, preview: true }));
      for (const w of MUST) {
        expect(full, `${key} ${w}`).toContain(w);
        expect(empty, `${key} ${w}`).toContain(w);
      }
    }
  });
  it('쪽 종류 · 순서가 다섯 틀 같다 · 모션 쪽(DM · 이메일) 있음 · 업종 쪽 제목은 틀끼리 겹치지 않음', () => {
    const kinds = (html: string) => [...html.matchAll(/<section class="slide[^"]*" data-kind="([a-z_]+)"/g)].map((m) => m[1]);
    const titles = new Set<string>();
    for (const key of PITCH_TEMPLATE_KEYS) {
      const html = renderPitchHtml(fullInput(key, '시험 업체'));
      expect(kinds(html)).toEqual([...PITCH_PAGE_KINDS]);
      const t = PITCH_TEMPLATES[key];
      for (const title of [t.copy.flow.title, t.copy.journeys.title]) {
        expect(titles.has(title)).toBe(false);
        titles.add(title);
      }
    }
    expect(PITCH_PAGE_KINDS).toContain('dm');
    expect(PITCH_PAGE_KINDS).toContain('email');
  });
  it('★1209 영상 쪽 = 업종마다 그 레시피 예시 CF(data:video/mp4 · 파일 해시 그대로) · 소리 없이 시작 + 소리 단추 · 가상 브랜드 표기 · 인쇄 때 단추 숨김', async () => {
    const { recipeOf } = await import('../video-cf-recipes');
    const crypto = await import('crypto');
    const want: Record<PitchTemplateKey, string> = { beauty: 'beauty-kyeolon', fashion: 'fashion-soyo', food: 'food-ohudam', commerce: 'commerce-haru', derma: 'clinic-thermage' };
    for (const key of PITCH_TEMPLATE_KEYS) {
      expect(pitchCfOf(key)?.id, key).toBe(want[key]);   // ★ C196 기본 = 지금 레시피 예시 그대로
      const r = recipeOf(want[key])!;
      const html = renderPitchHtml(fullInput(key, '시험 업체'));
      const sec = html.slice(html.indexOf('data-kind="video"'), html.indexOf('data-kind="services"'));
      const m = /<video class="cf" src="data:video\/mp4;base64,([A-Za-z0-9+/=]+)" muted loop playsinline preload="auto"><\/video>/.exec(sec);
      expect(m, key).toBeTruthy();
      expect(crypto.createHash('sha256').update(Buffer.from(m![1], 'base64')).digest('hex'), key).toBe(r.sample.sha256);
      expect(sec, key).toContain('<button type="button" class="vbtn" tabindex="-1">소리 켜고 보기</button>');
      const text = pitchVisibleText(sec);
      expect(text, key).toContain(`가상 브랜드 ${r.labels.brand}`);
      for (const line of r.sample.lines) expect(text, key).not.toContain(line); // 대사(혜택 숫자) 글자 0
    }
    const html = renderPitchHtml(fullInput('food', '시험 식당'));
    expect(html.slice(html.indexOf('@media print'))).toMatch(/\.vbtn \{ display: none !important; \}/);
  });
  it('특화 서비스 = 다섯 모두 Team 한줄로에서 전담마케터와 · 대행발송 = 정해진 요청서 양식 → 발송 담당 → 업체 담당자 테스트 문자 승인 뒤 발송(Harold 1203 「이 문안으로 고쳐」)', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const text = pitchVisibleText(renderPitchHtml(fullInput(key, '시험 업체')));
      expect(text, key).toContain('다섯 가지 모두 Team 한줄로에서 시험 업체 전담마케터와 이야기하며 진행합니다.');
      // 테스트 문자 확인 → 승인 = 두 단계(docs/FEATURE-AGENCY-SEND.md §1 흐름 · Codex 문안 1R)
      expect(text, key).toContain('정해진 요청서 양식으로 요청하시면 발송 담당이 받아, 시험 업체 담당자가 테스트 문자를 확인하고 승인하면 보냅니다');
      expect(text, key).not.toContain('테스트 문자로 승인');
      expect(text, key).toContain('대행발송은 정해진 양식으로 요청하면 발송 담당이 맡습니다');
      expect(text, key).not.toContain('문안과 받을 고객을 주시면');
      expect(text, key).not.toContain('서비스로 나눠 맡습니다');
      expect(text, key).not.toMatch(/Agent/); // 내부 배정 이름(대행발송 Agent)은 고객 글에 0 · 고객 글 = 「발송 담당」
    }
  });
  it('줄인 움직임 설정이면 마지막 장면을 정지로(규칙 존재) · 인쇄 규칙 존재', () => {
    const html = renderPitchHtml(fullInput('food', '시험 식당'));
    expect(html).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(html).toMatch(/@media print/);
  });
});

describe('업체만 바뀜', () => {
  it('같은 틀 · 다른 업체 둘 = 업체 이름(첫 글자 동그라미 포함) · 제품명 · 이미지 data 를 빼면 글자 그대로 같다', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const a = renderPitchHtml(fullInput(key, '시세이도', PNG, '가제품'));
      const b = renderPitchHtml(fullInput(key, '톤28', PNG2, '나제품'));
      const norm = (h: string, name: string, prefix: string) => h
        .split(name).join('{업체}')
        // 메일함 · Team 방의 업체 첫 글자 동그라미(★1203 실제 메일함) · 그 두 자리만
        .split(`<span class="av">${name[0]}</span>`).join('<span class="av">{첫 글자}</span>')
        .split(`<span class="a">한</span><span>${name[0]}</span>`).join('<span class="a">한</span><span>{첫 글자}</span>')
        .replace(new RegExp(`${prefix} (\\d)`, 'g'), '{제품 $1}')
        .replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, '{이미지}');
      expect(norm(a, '시세이도', '가제품')).toBe(norm(b, '톤28', '나제품'));
    }
  });
});

describe('묶음 · 금지 글자', () => {
  it('바깥 주소 0(src · href · url() 은 data: 뿐) · robots · referrer meta', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const html = renderPitchHtml(fullInput(key, '시험 업체'));
      for (const m of html.matchAll(/\b(?:src|href)\s*=\s*"([^"]*)"/g)) expect(m[1].startsWith('data:')).toBe(true);
      for (const m of html.matchAll(/url\(\s*['"]?([^'")]+)/g)) expect(m[1].startsWith('data:') || m[1].startsWith('#')).toBe(true);
      expect(html).not.toMatch(/https?:\/\//);
      expect(html).toContain('<meta name="robots" content="noindex, nofollow, noarchive">');
      expect(html).toContain('<meta name="referrer" content="no-referrer">');
    }
  });
  it('보이는 글자 = 가운뎃점 · 줄표 · 모델명 · 가격 꼴 · 로드맵 낱말 0 · 효능 단정 0', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const text = pitchVisibleText(renderPitchHtml(fullInput(key, '시험 업체')));
      expect(text, key).not.toMatch(/[·•—–]/);
      expect(text, key).not.toMatch(/opus|sonnet|haiku|claude|anthropic|gpt|gemini|openai/i);
      expect(text, key).not.toMatch(/\d[\d,]*[ \t]*원|\d+[ \t]*%/); // 줄 안의 가격 꼴(번호 칸 뒤 줄의 「원산지」는 다른 마디)
      expect(text, key).not.toMatch(/출시 예정|예정입니다|곧 나옵|로드맵|준비 중/);
      expect(claimsEfficacy(text), key).toBe(false);
    }
  });
  it('문자 · DM · 이메일 예시 글자에 혜택 꼴 0(무료수신거부 표기만 예외)', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const c = PITCH_TEMPLATES[key].copy;
      const samples = [c.dm.sms, c.dm.headline, c.dm.sub, c.dm.cta, c.mail.subject, c.mail.headline, c.mail.cta].join(' ');
      expect(hasBenefitPattern(samples.replace(/무료수신거부/g, '')), key).toBe(false);
    }
  });
});

describe('★1203 정제 — 전담마케터 일 · 실제 메일함 · 열람 기록 신호', () => {
  it('전담마케터 = 문자 · DM · 이메일 · 쇼츠 · AI CF · 바이럴 · 프로모션과 캠페인 설계(Harold 1203 원문) · 맡기는 곳 이야기 0', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const text = pitchVisibleText(renderPitchHtml(fullInput(key, '시험 업체')));
      for (const w of ['쇼츠', 'AI CF', '프로모션과 캠페인', '블로그와 SNS 바이럴', '전담마케터가 문자, DM, 이메일, 쇼츠와 AI CF, 바이럴까지 맡습니다']) expect(text, `${key} ${w}`).toContain(w);
      expect(text, key).not.toMatch(/하청|외주|협력사|파트너사|위탁/);
    }
  });
  it('이메일 쪽 = 메일함 모양(받은메일함 · 메일 검색 · 광고 제목 · 수신거부 줄) · 창 장식 점 0', () => {
    for (const key of PITCH_TEMPLATE_KEYS) {
      const html = renderPitchHtml(fullInput(key, '시험 업체'));
      const text = pitchVisibleText(html);
      for (const w of ['받은메일함', '메일 검색', `(광고) ${PITCH_TEMPLATES[key].copy.mail.subject}`, '수신거부']) expect(text, `${key} ${w}`).toContain(w);
      expect(html, key).not.toContain('class="wh"');
      expect(html, key).not.toMatch(/class="win[^"]*"[^>]*>\s*<div class="wh/);
    }
  });
  it('열람 기록 신호 = 발급본에만(미리보기 0) · 같은 주소의 /api/public/visits 로만 · 페이지 이름 = pitch-앞 8자', () => {
    const issued = renderPitchHtml(fullInput('beauty', '시험 업체'));
    const preview = renderPitchHtml({ ...fullInput('beauty', '시험 업체'), preview: true });
    expect(issued).toContain("fetch('/api/public/visits/' + path");
    expect(issued).toContain("page: 'pitch-' + m[1]");
    expect(preview).not.toContain('/api/public/visits/');
    // 가장 멀리 간 쪽 = 넘기기 스크립트가 적고 열람 신호가 읽는다
    expect(issued).toContain('if (i > (+deck.dataset.max || 0)) deck.dataset.max = i;');
    // 지금 쪽 · 본 쪽 = 60% 이상 보일 때만(엿본 다음 쪽 0 · Codex 정제 1R #2) · 그 판정이 본 쪽 갱신보다 앞
    const io = issued.slice(issued.indexOf('new IntersectionObserver('), issued.indexOf('deck.dataset.max = i;'));
    expect(io).toContain('if (!(on && e.intersectionRatio >= 0.6)) return;');
  });
});

describe('이미지 칸', () => {
  it('칸이 빠지면 발급용 렌더는 던지고 · 미리보기는 빈 칸 자리로 그린다', () => {
    const input = fullInput('derma', '시험 병원');
    const first = PITCH_TEMPLATES.derma.slots[0].id;
    delete (input.images as Record<string, string>)[first];
    expect(() => renderPitchHtml(input)).toThrow();
    expect(renderPitchHtml({ ...input, preview: true })).toContain('class="ph');
  });
  it('제품 수가 틀과 다르면 던진다 · 이미지 꼴이 data:image 가 아니면 던진다', () => {
    const input = fullInput('commerce', '시험 몰');
    expect(() => renderPitchHtml({ ...input, products: input.products.slice(1) })).toThrow();
    const bad = fullInput('commerce', '시험 몰');
    (bad.images as Record<string, string>)[PITCH_TEMPLATES.commerce.slots[0].id] = 'https://example.invalid/a.png';
    expect(() => renderPitchHtml(bad)).toThrow();
  });
  it('칸 이미지는 칸 수만큼 그 칸 자리에 들어간다(같은 이미지 반복은 표지 포스터 재사용만)', () => {
    const t = PITCH_TEMPLATES.beauty;
    const input = fullInput('beauty', '시험 화장품');
    input.images = Object.fromEntries(t.slots.map((s, i) => [s.id, `data:image/png;base64,AAAA${String(i).padStart(2, '0')}`]));
    const html = renderPitchHtml(input);
    for (const s of t.slots) expect(html).toContain(input.images[s.id]);
  });
});

describe('휠 · 터치패드 쪽 넘김(발급본 스크립트의 실제 처리기)', () => {
  // 발급본 HTML 에서 휠 처리기를 그대로 꺼내 가짜 시계로 돌린다 · 터치패드 신호 간격 = 16ms
  const run = (moves: Array<{ dy: number; after?: number; ctrlKey?: boolean; metaKey?: boolean }>) => {
    const html = renderPitchHtml(fullInput('beauty', '시험 화장품'));
    const body = /let lastWheel = 0;\s*deck\.addEventListener\('wheel', (\(e\) => \{[\s\S]*?\n {2}\}), \{ passive: false \}\);/.exec(html)![1];
    let now = 1000, cur = 5, stopped = 0;
    const onWheel = new Function('go', 'cur', 'performance', `let lastWheel = 0; return ${body.replace(/\bcur\b/g, 'cur()')};`)(
      (i: number) => { cur = i; }, () => cur, { now: () => now });
    for (const m of moves) { now += m.after ?? 16; onWheel({ deltaY: m.dy, ctrlKey: !!m.ctrlKey, metaKey: !!m.metaKey, preventDefault: () => { stopped++; } }); }
    return { cur, stopped };
  };
  const swipe = (...dys: number[]) => dys.map((dy, i) => ({ dy, after: i ? 16 : 1000 }));
  it('첫 신호가 아주 작아도 한 번 쓸어내리면 한 쪽 · 이어지는 관성은 세지 않는다', () => {
    expect(run(swipe(1, 5, 18, 45, 21, 6, 3, 2, 1)).cur).toBe(6);
    expect(run(swipe(-1, -4, -30, -12, -2)).cur).toBe(4);
    expect(run([...swipe(1, 5, 40, 3, 1), ...swipe(2, 9, 40, 3, 1)]).cur).toBe(7);
  });
  it('마우스 휠 한 칸 = 한 쪽 · 아주 작은 떨림만으로는 넘기지 않는다', () => {
    expect(run(swipe(120)).cur).toBe(6);
    expect(run(swipe(1, 2, -1, 2)).cur).toBe(5);
  });
  it('Ctrl · Command 를 누른 휠 = 브라우저 확대 · 축소에 맡긴다(기본 동작을 막지 않고 쪽도 그대로)', () => {
    expect(run([{ dy: 40, after: 1000, ctrlKey: true }, { dy: 40, after: 1000, metaKey: true }])).toEqual({ cur: 5, stopped: 0 });
  });
});
