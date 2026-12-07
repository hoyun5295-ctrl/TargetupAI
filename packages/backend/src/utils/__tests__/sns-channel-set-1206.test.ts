/**
 * ★ 2026-12-06 Team 한줄로 §26-6 하람(SNS) — 한줄로AI 쪽 계약 시험
 *   채널 묶음 엔진(generateSnsChannelSet · 칸 거름) · 채널 말투 저장(키 하나만) · 점검 길 sns · 다리(team-sns) 게시 판정.
 *   AI · DB · 라우트 처리 함수 = 가짜(실 AI · 실 PG 0).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../services/ai', () => ({ callAIWithFallback: vi.fn(), withCopyRules: (s: string) => s }));
vi.mock('../brand-voice-prompt', () => ({
  VOICE_KIND_BY_STEP: 'by_step', voiceLearned: async () => false, getBrandVoiceSnapshot: async () => null, voiceLearnedOf: () => false, resolveGuidelineFor: () => null,
  composeVoicePrompt: async (i: { basePrompt: string }) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }),
}));
vi.mock('../../config/database', () => ({ query: vi.fn(), pool: { connect: vi.fn() } }));
vi.mock('../../routes/sns', () => ({ snsHandlers: { overview: 'overview', postsList: 'postsList', post: 'post', posts: 'posts' } }));
vi.mock('../team-produce', () => ({ callHandler: vi.fn(), produceDoor: vi.fn(async () => null) }));

import { callAIWithFallback } from '../../services/ai';
import { query, pool } from '../../config/database';
import { callHandler } from '../team-produce';
import {
  unmaskSubset, linksExactlyInOriginal, guardChannelField, generateSnsChannelSet, SNS_TAG_IDEAS_MAX,
} from '../sns-caption-ai';
import { SNS_PLATFORMS, SNS_PASTE_CHANNELS, SNS_WRITE_CHANNELS, isSnsPlatform, isSnsWriteChannel } from '../sns-constants';
import { patchSnsChannelVoice } from '../sns-tag-set';
import { findPublishedChannels, publishSnsVersion, snsTeamComposeId, snsDraftKeyOf } from '../team-sns';
import { snsComposePostId } from '../sns-compose';

const ai = callAIWithFallback as unknown as ReturnType<typeof vi.fn>;
const q = query as unknown as ReturnType<typeof vi.fn>;
const connect = (pool as any).connect as ReturnType<typeof vi.fn>;
const handler = callHandler as unknown as ReturnType<typeof vi.fn>;

describe('채널 상수 — 연결 넷 그대로 · 붙여넣기 둘 따로', () => {
  it('SNS_PLATFORMS 는 넷 그대로 · 쓰기 채널은 여섯', () => {
    expect([...SNS_PLATFORMS]).toEqual(['instagram', 'threads', 'facebook_page', 'x']);
    expect([...SNS_PASTE_CHANNELS]).toEqual(['naver_blog', 'kakao_channel']);
    expect(SNS_WRITE_CHANNELS).toHaveLength(6);
    expect(isSnsPlatform('naver_blog')).toBe(false);
    expect(isSnsWriteChannel('naver_blog')).toBe(true);
    expect(isSnsWriteChannel('tiktok')).toBe(false);
  });
});

describe('칸 거름', () => {
  const valueOf = new Map([['{{k1}}', 'https://shop.kr/a'], ['{{k2}}', '30% 할인']]);
  it('unmaskSubset — 빠진 토큰은 되고 모르는 · 깨진 토큰은 버린다', () => {
    expect(unmaskSubset('오늘만 {{k2}}', valueOf)).toBe('오늘만 30% 할인');
    expect(unmaskSubset('주소 {{k9}}', valueOf)).toBeNull();
    expect(unmaskSubset('주소 {{k1', valueOf)).toBeNull();
  });
  it('linksExactlyInOriginal — 같은 호스트 다른 경로도 아님', () => {
    expect(linksExactlyInOriginal('여기 https://shop.kr/a', '주문 https://shop.kr/a')).toBe(true);
    expect(linksExactlyInOriginal('여기 https://shop.kr/b', '주문 https://shop.kr/a')).toBe(false);
  });
  it('guardChannelField(refine) — 새 숫자 · 새 링크 · 모르는 토큰 = 그 칸 버림 · 사유 하나', () => {
    const ctx = { mode: 'refine' as const, license: '가을 신메뉴 나왔어요 https://shop.kr/a', valueOf: new Map([['{{k1}}', 'https://shop.kr/a']]) };
    expect(guardChannelField('가을 신메뉴 {{k1}}', ctx)).toEqual({ ok: true, text: '가을 신메뉴 https://shop.kr/a', efficacyDropped: 0 });
    expect(guardChannelField('가을 신메뉴 3종이 나왔어요', ctx)).toEqual({ ok: false, reason: 'number' });
    expect(guardChannelField('가을 신메뉴 https://other.kr', ctx)).toEqual({ ok: false, reason: 'link' });
    expect(guardChannelField('가을 신메뉴 {{k5}}', ctx)).toEqual({ ok: false, reason: 'token' });
    expect(guardChannelField('', ctx)).toEqual({ ok: false, reason: null });
  });
  it('guardChannelField(photo_draft) — 사진 속 링크와 같은 호스트 다른 경로 = 그 칸 버림(사유 link)', () => {
    const ctx = { mode: 'photo_draft' as const, license: '가을 신메뉴\nhttps://shop.kr/a', valueOf: new Map<string, string>() };
    expect(guardChannelField('가을 신메뉴 https://shop.kr/a', ctx)).toMatchObject({ ok: true });
    expect(guardChannelField('가을 신메뉴 https://shop.kr/b', ctx)).toEqual({ ok: false, reason: 'link' });
  });
});

describe('generateSnsChannelSet — AI 한 번 · 채널마다 거름', () => {
  const base = {
    companyId: 'c', userId: 'u', message: '가을 신메뉴 나왔어요. 주문은 https://shop.kr/a',
    channels: ['instagram', 'threads', 'naver_blog', 'kakao_channel', 'x'] as const,
    instagramFormat: 'carousel' as const, slideCount: 3, tagSet: ['카페', '가을'], voices: { threads: 'banmal' as const },
    media: { images: [{ media_type: 'image/jpeg', data: 'x' }], imageCount: 1, videoCount: 0 },
  };
  beforeEach(() => { ai.mockReset(); });

  it('채널 꼴 · 태그 부분집합 · 태그 후보 · 카드 링크 · 버린 칸 사유', async () => {
    ai.mockResolvedValueOnce(JSON.stringify({
      channels: {
        instagram: { caption: '가을 신메뉴가 나왔어요 {{k1}}', tags: ['카페', '바이럴'], slides: [{ text: '가을 신메뉴' }, { text: '주문은 링크에서' }] },
        threads: { text: '가을 신메뉴 나왔어. 먹어 볼래?', tags: [] },
        naver_blog: { title: '가을 신메뉴', sections: [{ heading: '메뉴', body: '가을 신메뉴가 나왔어요', photo: 1 }, { heading: '주문', body: '{{k1}}', photo: 7 }], tags: ['가을'] },
        kakao_channel: { cards: [{ text: '가을 신메뉴', link: '{{k1}}' }, { text: '주문하기', link: 'https://evil.kr' }] },
        x: { text: '가을 신메뉴 5종 출시', tags: [] },
        tiktok: { text: '꼴 밖 채널' },
      },
      tagIdeas: ['신메뉴', '카페', '#가을디저트', '신메뉴'],
    }));
    const r = await generateSnsChannelSet({ ...base, channels: [...base.channels] });
    expect(ai).toHaveBeenCalledTimes(1);
    const call = ai.mock.calls[0][0];
    expect(call.images).toBeUndefined(); // 다듬기 = 사진을 AI 에 넘기지 않음(캡션 길과 같음)
    expect(call.userMessage).toContain('threads(스레드)');
    expect(call.userMessage).toMatch(/threads[^\n]*말투 = 반말/);
    expect(call.userMessage).toMatch(/instagram[^\n]*말투 = 해요체/);
    expect(call.userMessage).not.toContain('https://shop.kr/a'); // 링크 = 토큰으로 가려 넘김

    expect(r.mode).toBe('refine');
    // 요청 3장 · 답 2장 = 셋째 장은 빈 글로 제자리(앞으로 당기지 않음) + 채우라는 한 줄
    expect(r.channels.instagram).toEqual({ caption: '가을 신메뉴가 나왔어요 https://shop.kr/a', tags: ['카페'], slides: [{ text: '가을 신메뉴' }, { text: '주문은 링크에서' }, { text: '' }] });
    expect(r.notes.instagram).toContain('3번째 장 글을 쓰지 못했어요. 그 장은 직접 채워 주세요.');
    expect(r.channels.threads).toEqual({ text: '가을 신메뉴 나왔어. 먹어 볼래?', tags: [] });
    expect(r.notes.threads).toEqual(['링크 · 금액 1개가 이 채널 글에서 빠졌어요.']);
    expect(r.channels.naver_blog).toEqual({ title: '가을 신메뉴', sections: [{ heading: '메뉴', body: '가을 신메뉴가 나왔어요', photo: 1 }, { heading: '주문', body: 'https://shop.kr/a', photo: null }], tags: ['가을'] });
    expect(r.channels.kakao_channel).toEqual({ cards: [{ text: '가을 신메뉴', link: 'https://shop.kr/a' }, { text: '주문하기', link: '' }] });
    expect(r.notes.kakao_channel).toEqual(['AI가 원래 없던 링크를 넣으려 해서 그 링크는 넣지 않았어요.']);
    expect(r.channels.x).toBeUndefined();
    expect(r.notes.x).toEqual(['AI가 원래 없던 숫자를 넣으려 해서 그 칸은 넣지 않았어요.', '이 채널 글을 쓰지 못했어요. 한 번 더 눌러 주세요.']);
    expect((r.channels as any).tiktok).toBeUndefined();
    expect(r.tagIdeas).toEqual(['신메뉴', '가을디저트']);
    expect(r.note).toBeNull();
  });

  it('인스타그램 single = slides 칸 없음 · 태그 후보 10개까지', async () => {
    ai.mockResolvedValueOnce(JSON.stringify({
      channels: { instagram: { caption: '가을 신메뉴가 나왔어요', tags: [], slides: [{ text: '버릴 장' }] } },
      tagIdeas: Array.from({ length: 15 }, (_, i) => `후보${String.fromCharCode(0xac00 + i)}`),
    }));
    const r = await generateSnsChannelSet({ ...base, channels: ['instagram'], instagramFormat: 'single' });
    expect(r.channels.instagram).toEqual({ caption: '가을 신메뉴가 나왔어요', tags: [] });
    expect(r.tagIdeas).toHaveLength(SNS_TAG_IDEAS_MAX);
  });

  it('캐러셀 가운데 장이 버려지면 빈 글로 제자리(뒤 장이 당겨지지 않음)', async () => {
    ai.mockResolvedValueOnce(JSON.stringify({
      channels: { instagram: { caption: '가을 신메뉴가 나왔어요', tags: [], slides: [{ text: '가을 신메뉴' }, { text: '99개 한정' }, { text: '주문은 링크에서' }] } },
      tagIdeas: [],
    }));
    const r = await generateSnsChannelSet({ ...base, channels: ['instagram'] });
    expect((r.channels.instagram as any).slides).toEqual([{ text: '가을 신메뉴' }, { text: '' }, { text: '주문은 링크에서' }]);
    expect(r.notes.instagram).toContain('2번째 장 글을 쓰지 못했어요. 그 장은 직접 채워 주세요.');
  });

  it('글 0 · 사진 0 = 잠금 문장 · AI 0', async () => {
    const r = await generateSnsChannelSet({ ...base, message: '', media: { images: [], imageCount: 0, videoCount: 0 }, channels: ['threads'] });
    expect(r.mode).toBe('locked');
    expect(r.note).toBe('글을 한 줄 쓰거나 사진을 올리면 AI가 도와드려요.');
    expect(ai).not.toHaveBeenCalled();
  });

  it('모두 비면 note 한 줄', async () => {
    ai.mockResolvedValueOnce(JSON.stringify({ channels: { threads: { text: '가을 신메뉴 99개' } }, tagIdeas: [] }));
    const r = await generateSnsChannelSet({ ...base, channels: ['threads'] });
    expect(r.channels).toEqual({});
    expect(r.note).toBe('채널 글을 쓰지 못했어요. 한 번 더 눌러 주세요.');
  });

  it('AI 답을 못 읽으면 note · 채널 0', async () => {
    ai.mockResolvedValueOnce('JSON 아님');
    const r = await generateSnsChannelSet({ ...base, channels: ['threads'] });
    expect(r.channels).toEqual({});
    expect(r.note).toBe('AI 답을 읽지 못했어요. 한 번 더 눌러 주세요.');
  });
});

describe('채널 말투 저장 — sns_channel_voice 키 하나만', () => {
  beforeEach(() => { connect.mockReset(); });
  it('꼴 밖 값 = DB 0', async () => {
    await expect(patchSnsChannelVoice('c', { threads: 'casual' })).rejects.toMatchObject({ code: 'VOICE_INVALID' });
    await expect(patchSnsChannelVoice('c', { tiktok: 'banmal' })).rejects.toMatchObject({ code: 'VOICE_INVALID' });
    await expect(patchSnsChannelVoice('c', {})).rejects.toMatchObject({ code: 'VOICE_INVALID' });
    expect(connect).not.toHaveBeenCalled();
  });
  it('행 잠금 · jsonb_set 이 그 키만 · null = 지움', async () => {
    const calls: Array<[string, unknown[] | undefined]> = [];
    const client = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        calls.push([sql, params]);
        if (/FOR UPDATE/.test(sql)) return { rows: [{ brand_kit: { sns_channel_voice: { threads: 'banmal', x: 'hamnida' }, sns_tag_set: ['카페'] } }] };
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    connect.mockResolvedValueOnce(client);
    const next = await patchSnsChannelVoice('c', { x: null, naver_blog: 'hamnida' });
    expect(next).toEqual({ threads: 'banmal', naver_blog: 'hamnida' });
    const upd = calls.find(([s]) => /UPDATE companies/.test(s))!;
    expect(upd[0]).toContain("'{sns_channel_voice}'");
    expect(JSON.parse(String(upd[1]![1]))).toEqual({ threads: 'banmal', naver_blog: 'hamnida' });
    expect(calls.map(([s]) => s.trim().split(/\s+/)[0])).toEqual(['BEGIN', 'SELECT', 'UPDATE', 'COMMIT']);
    expect(client.release).toHaveBeenCalled();
  });
});

describe('점검 길 sns — SNS 판은 sns 길만', async () => {
  const { measurePairOk, MEASURE_PATHS } = await import('../team-copy-measure');
  it('짝', () => {
    expect(MEASURE_PATHS).toContain('sns');
    expect(measurePairOk('sns', 'SNS')).toBe(true);
    expect(measurePairOk('sns', 'LMS')).toBe(false);
    expect(measurePairOk('direct', 'SNS')).toBe(false);
    expect(measurePairOk('mail', 'EMAIL')).toBe(true);
    expect(measurePairOk('dm', 'LMS')).toBe(true);
  });
});

describe('다리 게시(team-sns)', () => {
  const user = { companyId: '11111111-1111-4111-8111-111111111111', userId: '22222222-2222-4222-8222-222222222222', loginId: 'u', userType: 'company_admin' as const };
  const otherUser = '33333333-3333-4333-8333-333333333333';
  const key = snsDraftKeyOf({ teamCompanyId: '44444444-4444-4444-8444-444444444444', draftId: '55555555-5555-4555-8555-555555555555', version: 2 })!;
  const accountId = '66666666-6666-4666-8666-666666666666';
  const lockClient = (ok: boolean) => ({ query: vi.fn(async (sql: string) => ({ rows: /pg_try_advisory_lock/.test(sql) ? [{ ok }] : [] })), release: vi.fn() });
  beforeEach(() => { q.mockReset(); connect.mockReset(); handler.mockReset(); });

  it('시안 열쇠 꼴', () => {
    expect(snsDraftKeyOf({ teamCompanyId: 'x', draftId: key.draftId, version: 1 })).toBeNull();
    expect(snsDraftKeyOf({ ...key, version: 0 })).toBeNull();
    expect(snsTeamComposeId(key, 'instagram')).not.toBe(snsTeamComposeId(key, 'threads'));
    expect(snsTeamComposeId(key, 'instagram')).toBe(snsTeamComposeId({ ...key }, 'instagram'));
  });

  it('findPublishedChannels — 다른 직원이 올린 글도 찾는다', async () => {
    const theirs = snsComposePostId(user.companyId, otherUser, snsTeamComposeId(key, 'instagram'));
    q.mockImplementation(async (sql: string) => {
      if (/team_produce_attempts/.test(sql)) return { rows: [{ user_id: otherUser }] };
      if (/FROM sns_posts/.test(sql)) return { rows: [{ id: theirs }] };
      return { rows: [] };
    });
    const m = await findPublishedChannels(user.companyId, key, ['instagram', 'threads'], user.userId);
    expect(m.get('instagram')).toBe(theirs);
    expect(m.get('threads')).toBeNull();
    expect(String(q.mock.calls[0][0])).toContain("kind = 'sns_publish'");
  });

  const inp = { key, channels: [{ channel: 'instagram', text: '가을 신메뉴', tags: ['카페'], mediaIds: [], accountId }] };

  it('잠금 못 잡음 = 409 · 처리 함수 0', async () => {
    connect.mockResolvedValueOnce(lockClient(false));
    const r = await publishSnsVersion(user, inp);
    expect(r).toMatchObject({ ok: false, code: 'SNS_PUBLISH_BUSY', status: 409 });
    expect(handler).not.toHaveBeenCalled();
  });

  it('계정 채널 다름 = 400 ACCOUNT_CHANNEL_MISMATCH · 처리 함수 0', async () => {
    const lc = lockClient(true);
    connect.mockResolvedValueOnce(lc);
    q.mockImplementation(async (sql: string) => ({ rows: /FROM sns_accounts/.test(sql) ? [{ platform: 'threads' }] : [] }));
    const r = await publishSnsVersion(user, inp);
    expect(r).toMatchObject({ ok: false, code: 'ACCOUNT_CHANNEL_MISMATCH', status: 400 });
    expect(handler).not.toHaveBeenCalled();
    expect(lc.query.mock.calls.some(([s]) => /pg_advisory_unlock/.test(String(s)))).toBe(true);
    expect(lc.release).toHaveBeenCalled();
  });

  it('이미 있는 채널 = 다시 올리지 않음(글 읽기만)', async () => {
    connect.mockResolvedValueOnce(lockClient(true));
    const mine = snsComposePostId(user.companyId, user.userId, snsTeamComposeId(key, 'instagram'));
    q.mockImplementation(async (sql: string) => ({ rows: /FROM sns_posts/.test(sql) ? [{ id: mine }] : [] }));
    handler.mockResolvedValueOnce({ status: 200, body: { post: { id: mine, targets: [{ platform: 'instagram', status: 'published', permalink: 'https://example.invalid/p' }] } } });
    const r = await publishSnsVersion(user, inp);
    expect(r.ok).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0]).toBe('post');
    expect((r as any).result.channels[0]).toMatchObject({ channel: 'instagram', existing: true, postId: mine, status: 'published' });
  });

  it('없는 채널 = 그 채널 글 · 그 계정 · 고정 composeId 로 처리 함수 한 번', async () => {
    connect.mockResolvedValueOnce(lockClient(true));
    q.mockImplementation(async (sql: string) => ({ rows: /FROM sns_accounts/.test(sql) ? [{ platform: 'instagram' }] : [] }));
    handler.mockResolvedValueOnce({ status: 200, body: { success: true, postId: 'p1', published: true } });
    const r = await publishSnsVersion(user, inp);
    expect(r.ok).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0]).toBe('posts');
    expect(handler.mock.calls[0][2]).toEqual({ body: '가을 신메뉴', tags: ['카페'], mediaIds: [], accountIds: [accountId], composeId: snsTeamComposeId(key, 'instagram'), publish: {} });
  });

  it('꼴 밖 입력 = 400 · 잠금 0', async () => {
    const r = await publishSnsVersion(user, { key, channels: [{ channel: 'naver_blog', text: 'x', accountId }] });
    expect(r).toMatchObject({ ok: false, code: 'BAD_INPUT', status: 400 });
    expect(connect).not.toHaveBeenCalled();
  });
});
