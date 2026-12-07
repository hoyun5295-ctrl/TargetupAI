/**
 * ★ 2026-12-06 CT: Team 한줄로 하람(SNS) 다리(설계서 team-hanjullo docs/design.md §26-6 0-1 · C) — 처리 = SNS 라우트 처리 함수 그대로(이름 붙인 snsHandlers).
 *
 *   snsContextRead        = 읽기 · 계정 카드(GET /sns/overview 처리 함수 = 화면 카드 그대로) · 지난 게시 주제(GET /sns/posts page 1 · 담당 범위 그대로) ·
 *                           채널 말투 · 자주 쓰는 태그 · 계정 토큰 · 고객 개인정보 = 답에 0
 *   snsPublishedRead      = 읽기 · 시안 열쇠 + 채널 → findPublishedChannels → 있는 글마다 GET /sns/posts/:id 처리 함수(담당 범위 = 그 함수)
 *   publishSnsVersion     = 쓰기(시도 원장 sns_publish) · 판 하나씩(advisory lock) · composeId = 시안 열쇠 + 채널 고정 · 이미 있는 채널 = 처리 함수 0 ·
 *                           없는 채널 = 계정 · 채널 대조 → POST /sns/posts 처리 함수 한 번(그 채널 글 · 그 채널 계정)
 *   findPublishedChannels = 채널마다 있음 · 없음(+ 찾은 글 id = 이 파일 안에서만) · 바깥 답의 글 id · 내용 = 요청자 계정으로 부른 처리 함수 답뿐
 * 문 = SNS 다리 문 전부 처리 함수 앞에서 produceDoor(user, 'sns')(요금제 + 회사 개방 ENV · ⑩).
 */
import { pool, query } from '../config/database';
import { callHandler, produceDoor, type EngineOut } from './team-produce';
import { requestAs, type BridgeUser, type CapturedReply } from './reply-capture';
import type { ReadReply } from './team-msg-reads';
import { snsHandlers } from '../routes/sns';
import { resolveOwnerScope } from './owner-scope';
import { snsOwnerClause } from './sns-accounts';
import { snsComposePostId, snsUuidV5 } from './sns-compose';
import { readSnsChannelVoice, readSnsTagSet } from './sns-tag-set';
import { SNS_PLATFORMS, isSnsPlatform, type SnsPlatform } from './sns-constants';
import { copyCfToSnsMedia } from './sns-media';
import { maskPIIForAgent } from './pii-masking';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 지난 게시 주제 글 앞 글자 수 */
const PAST_TOPIC_CHARS = 60;
const POST_TEXT_MAX = 4000;
const POST_MEDIA_MAX = 10;

const replyOf = (r: CapturedReply): ReadReply => ({ status: r.status, body: r.body ?? { success: false, error: '한줄로AI 에서 처리하지 못했어요.' } });

async function snsGate(user: BridgeUser): Promise<ReadReply | null> {
  const door = await produceDoor(user, 'sns');
  return door ? { status: door.status, body: { success: false, code: door.code, error: door.message } } : null;
}

/** 시안 열쇠(Team 회사 · 시안 · 판) — 한 판 = 한 열쇠 */
export interface SnsDraftKey { teamCompanyId: string; draftId: string; version: number }
export function snsDraftKeyOf(v: any): SnsDraftKey | null {
  const version = Number(v?.version);
  if (!UUID_RE.test(String(v?.teamCompanyId ?? '')) || !UUID_RE.test(String(v?.draftId ?? '')) || !Number.isInteger(version) || version < 1 || version > 100_000) return null;
  return { teamCompanyId: String(v.teamCompanyId).toLowerCase(), draftId: String(v.draftId).toLowerCase(), version };
}
const keyText = (k: SnsDraftKey) => `${k.teamCompanyId}:${k.draftId}:${k.version}`;
/** 채널마다 composeId(판 · 채널마다 고정 · 누름마다 바뀌지 않음) */
export const snsTeamComposeId = (k: SnsDraftKey, channel: SnsPlatform) => snsUuidV5(`team-sns:${keyText(k)}:${channel}`);

/**
 * ★ §26-8 E 릴스 ③ 숏츠 CF 마무리 영상 → SNS 원본(다리 문 /v1/sns/video/from-cf) — 문 = SNS 문 · 복사 = CT copyCfToSnsMedia(sha256 = 컨펌한 바이트)
 *   답 = { key: sns_media id }(그 뒤 게시 = sns_publish mediaIds 그대로) · 다시 · 동시 = 같은 id
 */
export async function snsFromCf(user: BridgeUser, body: any): Promise<ReadReply> {
  const gate = await snsGate(user);
  if (gate) return gate;
  const videoJobId = String(body?.videoJobId ?? '').toLowerCase();
  const sha256 = String(body?.sha256 ?? '').toLowerCase();
  if (!UUID_RE.test(videoJobId) || !/^[0-9a-f]{64}$/.test(sha256)) return { status: 400, body: { success: false, code: 'BAD_INPUT', error: '요청 꼴이 맞지 않아요.' } };
  const r = await copyCfToSnsMedia({ companyId: user.companyId, videoJobId, sha256 });
  return r.ok ? { status: 200, body: { success: true, key: r.mediaId } } : { status: r.status, body: { success: false, code: r.code, error: r.message } };
}

// ── 읽기 ─────────────────────────────────────────────────────────────

export async function snsContextRead(user: BridgeUser): Promise<ReadReply> {
  const gate = await snsGate(user);
  if (gate) return gate;
  const ov = await callHandler(snsHandlers.overview, user, {});
  if (ov.status !== 200) return replyOf(ov);
  const list = await callHandler(snsHandlers.postsList, user, {}, { query: { page: '1' } });
  if (list.status !== 200) return replyOf(list);
  const [voices, tagSet] = await Promise.all([readSnsChannelVoice(user.companyId), readSnsTagSet(user.companyId)]);
  const posts = [...(Array.isArray(list.body?.upcoming) ? list.body.upcoming : []), ...(Array.isArray(list.body?.posts) ? list.body.posts : [])];
  const past = posts.slice(0, 20).map((p: any) => ({
    at: String(p?.created_at ?? ''),
    channels: [...new Set((Array.isArray(p?.targets) ? p.targets : []).map((t: any) => String(t?.platform ?? '')).filter(Boolean))],
    // 연락처 꼴(전화 · 메일 · 카드 · 주민 · 긴 숫자) = 자르기 전에 가린다(잘린 꼬리가 가림을 피하지 않게)
    topic: [...maskPIIForAgent(String(p?.body ?? '')).replace(/\s+/g, ' ').trim()].slice(0, PAST_TOPIC_CHARS).join(''),
  }));
  return {
    status: 200,
    body: { success: true, enabled: ov.body?.enabled === true, accounts: Array.isArray(ov.body?.accounts) ? ov.body.accounts : [], voices, tags: tagSet.tags, past },
  };
}

/**
 * 채널마다 이미 있는 글 — 후보 글 id = snsComposePostId(회사, 계정, composeId) · 계정 = 그 회사 sns_publish 시도를 한 계정 전부 + 지금 계정
 * (누른 직원 · 계정이 달라도 · 앞 시도가 중간에 멈췄어도 같은 판정). 답의 postId 는 이 파일 안에서만 쓴다.
 */
export async function findPublishedChannels(companyId: string, key: SnsDraftKey, channels: readonly SnsPlatform[], currentUserId: string): Promise<Map<SnsPlatform, string | null>> {
  const r = await query(`SELECT DISTINCT user_id FROM team_produce_attempts WHERE company_id = $1 AND kind = 'sns_publish'`, [companyId]);
  const users = [...new Set([currentUserId, ...r.rows.map((x: any) => String(x.user_id))])];
  const byPost = new Map<string, SnsPlatform>();
  for (const ch of channels) {
    const composeId = snsTeamComposeId(key, ch);
    for (const u of users) byPost.set(snsComposePostId(companyId, u, composeId), ch);
  }
  const out = new Map<SnsPlatform, string | null>(channels.map((c) => [c, null]));
  if (!byPost.size) return out;
  const found = await query(`SELECT id FROM sns_posts WHERE company_id = $1::uuid AND id = ANY($2::uuid[])`, [companyId, [...byPost.keys()]]);
  for (const row of found.rows) {
    const ch = byPost.get(String(row.id));
    if (ch && !out.get(ch)) out.set(ch, String(row.id));
  }
  return out;
}

/** 있는 글 하나 = 요청자 계정으로 GET /sns/posts/:id 처리 함수(404 = 다른 담당 범위 · 글 id · 내용 0) */
async function existingView(user: BridgeUser, channel: SnsPlatform, postId: string): Promise<Record<string, unknown>> {
  const r = await callHandler(snsHandlers.post, user, {}, { params: { id: postId } });
  if (r.status === 200 && r.body?.post) {
    const p = r.body.post;
    const t = (Array.isArray(p.targets) ? p.targets : []).find((x: any) => x?.platform === channel) ?? null;
    return { channel, existing: true, postId: String(p.id ?? postId), status: t?.status ?? null, permalink: t?.permalink ?? null, checkUrl: t?.checkUrl ?? null, verifiedAt: t?.verifiedAt ?? null, lastError: t?.lastError ?? null };
  }
  if (r.status === 404) return { channel, existing: true, postId: null, message: '다른 담당 범위의 글이에요.' };
  return { channel, existing: true, postId: null, message: String(r.body?.error || '글 상태를 읽지 못했어요.') };
}

export async function snsPublishedRead(user: BridgeUser, keyRaw: unknown, channelsRaw: unknown): Promise<ReadReply> {
  const key = snsDraftKeyOf(keyRaw);
  const channels = [...new Set((Array.isArray(channelsRaw) ? channelsRaw : []).filter(isSnsPlatform))] as SnsPlatform[];
  if (!key || !channels.length) return { status: 400, body: { success: false, code: 'BAD_INPUT', error: '요청 꼴이 맞지 않아요.' } };
  const gate = await snsGate(user);
  if (gate) return gate;
  const found = await findPublishedChannels(user.companyId, key, channels, user.userId);
  const out: Record<string, unknown>[] = [];
  for (const ch of channels) {
    const id = found.get(ch);
    out.push(id ? await existingView(user, ch, id) : { channel: ch, existing: false });
  }
  return { status: 200, body: { success: true, channels: out } };
}

// ── 쓰기(sns_publish) ───────────────────────────────────────────────────

interface PublishChannel { channel: SnsPlatform; text: string; tags: string[]; mediaIds: string[]; accountId: string }

function publishInputOf(inp: any): { key: SnsDraftKey; channels: PublishChannel[]; scheduledAt: string | null } | null {
  const key = snsDraftKeyOf(inp?.key);
  const list = Array.isArray(inp?.channels) ? inp.channels : [];
  if (!key || !list.length || list.length > SNS_PLATFORMS.length) return null;
  const seen = new Set<string>();
  const channels: PublishChannel[] = [];
  for (const c of list) {
    const media = Array.isArray(c?.mediaIds) ? c.mediaIds : [];
    if (!isSnsPlatform(c?.channel) || seen.has(c.channel) || typeof c.text !== 'string' || c.text.length > POST_TEXT_MAX || !UUID_RE.test(String(c.accountId ?? ''))
      || media.length > POST_MEDIA_MAX || !media.every((m: unknown) => typeof m === 'string' && UUID_RE.test(m)) || (c.tags !== undefined && !Array.isArray(c.tags))) return null;
    seen.add(c.channel);
    channels.push({ channel: c.channel, text: c.text, tags: (c.tags ?? []).map(String).slice(0, 50), mediaIds: media.map((m: string) => m.toLowerCase()), accountId: String(c.accountId).toLowerCase() });
  }
  const at = inp?.scheduledAt;
  if (at !== undefined && at !== null && typeof at !== 'string') return null;
  return { key, channels, scheduledAt: typeof at === 'string' && at ? at : null };
}

/** 한 판에 게시 하나씩 — 시안 열쇠의 advisory lock(전용 연결 · 끝나면 풂) · 못 잡음 = null */
async function withDraftLock<T>(key: SnsDraftKey, run: () => Promise<T>): Promise<T | null> {
  const client = await pool.connect();
  const k = keyText(key);
  try {
    const got = await client.query(`SELECT pg_try_advisory_lock(hashtext('team-sns-publish'), hashtext($1)) AS ok`, [k]);
    if (got.rows[0]?.ok !== true) return null;
    try {
      return await run();
    } finally {
      await client.query(`SELECT pg_advisory_unlock(hashtext('team-sns-publish'), hashtext($1))`, [k]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}

export async function publishSnsVersion(user: BridgeUser, inp: unknown): Promise<EngineOut> {
  const door = await produceDoor(user, 'sns');
  if (door) return { ok: false, code: door.code, message: door.message, status: door.status };
  const p = publishInputOf(inp);
  if (!p) return { ok: false, code: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.', status: 400 };
  const ran = await withDraftLock(p.key, async () => {
    const found = await findPublishedChannels(user.companyId, p.key, p.channels.map((c) => c.channel), user.userId);
    const ownerId = resolveOwnerScope(requestAs(user, {}));
    const results: Record<string, unknown>[] = [];
    let reached = false;
    for (const c of p.channels) {
      const composeId = snsTeamComposeId(p.key, c.channel);
      const have = found.get(c.channel);
      if (have) {
        results.push({ composeId, ok: true, ...(await existingView(user, c.channel, have)) });
        continue;
      }
      // 계정 대조 — 요청자 담당 범위의 그 채널 계정인가만(소유 = snsOwnerClause 그대로 · 활성 · 해제 판정 = 아래 처리 함수)
      const a = await query(`SELECT platform FROM sns_accounts WHERE company_id = $1::uuid AND id = $2::uuid AND ${snsOwnerClause('connected_by', 3)}`, [user.companyId, c.accountId, ownerId]);
      if (a.rows[0]?.platform !== c.channel) {
        results.push({ channel: c.channel, composeId, ok: false, existing: false, postId: null, code: 'ACCOUNT_CHANNEL_MISMATCH', message: '고른 계정이 이 채널 계정이 아니에요. 계정을 다시 골라 주세요.' });
        continue;
      }
      reached = true;
      const r = await callHandler(snsHandlers.posts, user, {
        body: c.text, tags: c.tags, mediaIds: c.mediaIds, accountIds: [c.accountId], composeId, publish: p.scheduledAt ? { scheduledAt: p.scheduledAt } : {},
      });
      const b = r.body ?? {};
      results.push(r.status === 200 && b.success !== false
        ? { channel: c.channel, composeId, ok: true, existing: b.existing === true, postId: b.postId ?? null, scheduledAt: b.scheduledAt ?? null, published: b.published ?? null }
        : { channel: c.channel, composeId, ok: false, existing: false, postId: null, code: String(b.code || `HTTP_${r.status}`), message: String(b.error || '게시하지 못했어요.') });
    }
    return { results, reached };
  });
  if (!ran) return { ok: false, code: 'SNS_PUBLISH_BUSY', message: '다른 직원이 이 시안을 올리는 중이에요. 끝난 뒤 다시 눌러 주세요.', status: 409 };
  // 채널 하나라도 처리 함수까지 갔거나 이미 있으면 done(한 채널 실패 = 그 채널만) · 전부 계정 대조 거절 = failed
  if (!ran.reached && !ran.results.some((x) => x.existing === true)) {
    const first = ran.results[0] as { code?: string; message?: string };
    return { ok: false, code: first?.code || 'ACCOUNT_CHANNEL_MISMATCH', message: first?.message || '게시하지 못했어요.', status: 400 };
  }
  return { ok: true, result: { channels: ran.results } };
}
