/**
 * Team 다리 묶음 2 남은 문 — 단위(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-5 C1 · C3 · D5 · H1 · H2 · §25-6)
 *   안내 문자 몸 판정(순수) · 글 정규화 정답 표(두 저장소 같은 파일) · 채널 말 · 대행료 라벨 프론트 대조 · 라우트 · 직접 SELECT 목록 계약.
 *   기대값 = 설계서 표 · 손으로 적은 글자(코드로 다시 계산하지 않음).
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { checkTeamNotice, TEAM_INVITE_TITLE } from '../team-notice';
import { normalizeSendText, sendTextHash } from '../team-proxy';
import { teamChannelOf, emailFullText, TEAM_RESULTS_DIRECT_SQL } from '../team-results';
import { TEAM_FEE_LABEL, isTeamBillingMonth } from '../team-billing';
import { invoiceViewUrl } from '../invoice-confirm';
import { emailSendingSet } from '../email-channel';

const src = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8');
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';   // 43자
const P = '01000001203';

describe('안내 문자 몸 판정 checkTeamNotice', () => {
  it('받는 쪽 없음 = staff · SMS · 제목 빈 글 · 글 그대로(자르지 않음)', () => {
    expect(checkTeamNotice({ phone: P, text: '[Team 한줄로] 새 일이 왔어요. team.hanjul.ai' })).toEqual({ phone: P, text: '[Team 한줄로] 새 일이 왔어요. team.hanjul.ai', audience: 'staff', type: 'S', title: '' });
    expect(checkTeamNotice({ phone: P, text: '[Team 한줄로] 연락 주세요', audience: 'urgent' })).toMatchObject({ audience: 'urgent', type: 'S' });
    expect(checkTeamNotice({ phone: P, text: '[Team 한줄로] 결과가 도착했어요 team.hanjullo.com', audience: 'member' })).toMatchObject({ audience: 'member', type: 'S' });
  });
  it('꼴 밖 = 문장(400) — 머리말 · 90바이트 · 번호 · 받는 쪽 · 빈 글', () => {
    expect(checkTeamNotice({ phone: P, text: '새 일이 왔어요' })).toHaveProperty('error');
    // 머리말 「[Team 한줄로] 」 = 14바이트(로마자 · 기호 · 공백 8 + 한글 셋 6)
    expect(checkTeamNotice({ phone: P, text: `[Team 한줄로] ${'가'.repeat(38)}` })).not.toHaveProperty('error');   // 14 + 76 = 90
    expect(checkTeamNotice({ phone: P, text: `[Team 한줄로] ${'가'.repeat(39)}` })).toHaveProperty('error');       // 92
    expect(checkTeamNotice({ phone: '0212345678', text: '[Team 한줄로] 안내' })).toHaveProperty('error');
    expect(checkTeamNotice({ phone: P, text: '[Team 한줄로] 안내', audience: 'boss' })).toHaveProperty('error');
    expect(checkTeamNotice({ phone: P, text: '   ' })).toHaveProperty('error');
    expect(checkTeamNotice(null)).toHaveProperty('error');
  });
  it('주소 = Team 호스트 둘(경로 0)만 · 그 밖 도메인 · 스킴 · Team 호스트에 경로 = 거절', () => {
    const ok = (t: string) => !('error' in checkTeamNotice({ phone: P, text: `[Team 한줄로] ${t}` }));
    expect(ok('team.hanjul.ai')).toBe(true);
    expect(ok('team.hanjullo.com 에서 확인')).toBe(true);
    expect(ok('team.hanjul.ai/x')).toBe(false);
    expect(ok('team.hanjul.ai?a=1')).toBe(false);
    expect(ok('evil.com')).toBe(false);
    expect(ok('https://team.hanjul.ai')).toBe(false);
    expect(ok('xteam.hanjul.ai')).toBe(false);
    expect(ok('team.hanjul.ai.evil.com')).toBe(false);
    expect(ok('bit.ly/abc')).toBe(false);
  });
  it('판정 = 적재 CT 가 큐에 넣는 정리본 — 보이지 않는 글자로 끊어 둔 주소도 정리 뒤 이어지면 거절 · 돌려주는 글 = 정리본', () => {
    // U+200B · U+FEFF = 적재 정리(cleanSmsTextAll)가 빼는 글자 → 「evil.com」 「bit.ly/x」가 된다
    expect(checkTeamNotice({ phone: P, text: '[Team 한줄로] evil​.com' })).toHaveProperty('error');
    expect(checkTeamNotice({ phone: P, text: '[Team 한줄로] bit﻿.ly/x' })).toHaveProperty('error');
    expect(checkTeamNotice({ phone: P, text: '[Team 한줄로] 안내​ team.hanjul.ai' })).toEqual({ phone: P, text: '[Team 한줄로] 안내 team.hanjul.ai', audience: 'staff', type: 'S', title: '' });
  });
  it('초대 = LMS · 제목 고정 · 초대 주소 정확히 하나 · 1,000바이트 안 · 머리말 없어도 됨', () => {
    const link = `team.hanjul.ai/join#t=${TOKEN}`;
    expect(checkTeamNotice({ phone: P, text: `한빛상사 방에 초대받았어요.\n${link}`, audience: 'invite' })).toEqual({ phone: P, text: `한빛상사 방에 초대받았어요.\n${link}`, audience: 'invite', type: 'L', title: TEAM_INVITE_TITLE });
    expect(TEAM_INVITE_TITLE).toBe('[Team 한줄로] 초대');
    expect(checkTeamNotice({ phone: P, text: '초대 주소 없음', audience: 'invite' })).toHaveProperty('error');
    expect(checkTeamNotice({ phone: P, text: `${link} ${link}`, audience: 'invite' })).toHaveProperty('error');
    expect(checkTeamNotice({ phone: P, text: `team.hanjul.ai/join#t=${TOKEN}x`, audience: 'invite' })).toHaveProperty('error');   // 44자 토큰
    expect(checkTeamNotice({ phone: P, text: `${link} evil.com`, audience: 'invite' })).toHaveProperty('error');
    // 초대 주소 앞에 주소 글자가 붙으면 다른 호스트의 경로 = 초대 주소 아님
    expect(checkTeamNotice({ phone: P, text: `evil.com/${link}`, audience: 'invite' })).toHaveProperty('error');
    expect(checkTeamNotice({ phone: P, text: `x${link}`, audience: 'invite' })).toHaveProperty('error');
    // 주소 65바이트(22 + 토큰 43) + 줄바꿈 1 = 66
    expect(checkTeamNotice({ phone: P, text: `${link}\n${'가'.repeat(467)}`, audience: 'invite' })).not.toHaveProperty('error');   // 66 + 934 = 1,000
    expect(checkTeamNotice({ phone: P, text: `${link}\n${'가'.repeat(468)}`, audience: 'invite' })).toHaveProperty('error');       // 1,002
  });
});

describe('글 정규화 — 두 저장소 같은 정답 표', () => {
  const file = join(__dirname, 'fixtures', 'team-normalize-golden.json');
  it('정답 표 파일 바이트 고정(Team 저장소 같은 파일 · 같은 해시)', () => {
    expect(createHash('sha256').update(readFileSync(file)).digest('hex')).toBe('186235bd6d6e280b67a6b9131a3c05600d1bc321bc96125bb0af90da83519207');
  });
  it('표의 줄마다 정규화 글 · 해시가 같다', () => {
    const rows = JSON.parse(readFileSync(file, 'utf8')) as Array<{ input: string; normalized: string; sha256: string }>;
    expect(rows.length).toBe(18);
    for (const r of rows) {
      expect(normalizeSendText(r.input), JSON.stringify(r.input)).toBe(r.normalized);
      expect(sendTextHash(r.input)).toBe(r.sha256);
    }
  });
});

describe('결과 · 목록 판정', () => {
  it('채널 말 = Team 시안 채널(알림톡 · 브랜드 전용 = kakao · 그 밖 = 문자 유형)', () => {
    expect(teamChannelOf('alimtalk', 'LMS')).toBe('kakao');
    expect(teamChannelOf('kakao_brand', 'LMS')).toBe('kakao');
    expect(teamChannelOf('kakao', 'SMS')).toBe('kakao');
    expect(teamChannelOf('sms', 'LMS')).toBe('lms');
    expect(teamChannelOf('both', 'MMS')).toBe('mms');
    expect(teamChannelOf('sms', 'SMS')).toBe('sms');
    expect(teamChannelOf(null, null)).toBe('sms');
  });
  it('이메일 전체 글 = 제목 + 줄바꿈 + 글 본문', () => {
    expect(emailFullText({ subject: '12월 소식', textBody: '본문' })).toBe('12월 소식\n본문');
    expect(emailFullText({ subject: '12월 소식', textBody: null })).toBe('12월 소식\n');
  });
  it('직접 SELECT = 목록의 여섯 문장뿐(team-results.ts 의 query( 호출이 모두 그 목록을 쓴다)', () => {
    const s = src('utils/team-results.ts');
    const calls = s.match(/await query\(([^,)]+)/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c).toMatch(/TEAM_RESULTS_DIRECT_SQL\.(campaignsList|campaignItems|pastList|dmList|campaignCounts|dmPages|dmCarriers)$/);
    expect(Object.keys(TEAM_RESULTS_DIRECT_SQL).sort()).toEqual(['campaignCounts', 'campaignItems', 'campaignsList', 'dmCarriers', 'dmList', 'dmPages', 'pastList']);
    for (const sql of Object.values(TEAM_RESULTS_DIRECT_SQL)) expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });
});

describe('이메일 발송 시도 시작 = 한 조각(emailSendingSet)', () => {
  it('email_campaigns 를 보내는 중으로 바꾸는 UPDATE = 조각만 씀(글자 그대로 status = sending 으로 바꾸는 줄 0) · 쓰는 곳 넷', () => {
    const root = join(__dirname, '..', '..');
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !/__tests__/.test(f));
    const direct: string[] = [];
    let uses = 0;
    for (const f of files) {
      const s = readFileSync(join(root, f), 'utf8');
      if (/UPDATE\s+email_campaigns\s+SET\s+status\s*=\s*'sending'/i.test(s)) direct.push(f);
      uses += (s.match(/SET \$\{(await emailSendingSet\(|sendingSet\})/g) ?? []).length;
    }
    expect(direct).toEqual([]);
    expect(uses).toBe(4);   // 즉시 발송 선점 · 다시 보내기 선점 · 예약 선점 · 발송 엔진
    expect(src('routes/email.ts')).toContain('const sendingSet = await emailSendingSet();');
    expect(src('utils/email-send-sweeper.ts')).toContain('await emailSendingSet({ scheduledRun: true })');
    expect(src('utils/email-channel.ts')).toContain('await emailSendingSet({ claimed: input.claimed, row: campaignRes.rows[0] })');
    // 선점한 뒤 엔진을 부르는 곳 셋 = claimed true · 선점 없는 플래너 = 넘기지 않음
    expect(src('routes/email.ts').match(/sendEmailCampaign\(\{[^}]*claimed: true \}\)/g)).toHaveLength(2);
    expect(src('utils/email-send-sweeper.ts').match(/sendEmailCampaign\(\{[^}]*claimed: true \}\)/g)).toHaveLength(1);
    expect(src('utils/planner-executor.ts')).toContain('sendEmailCampaign({ campaignId, recipients, immediate: true, notifyFailure: false })');
  });
  it('기준 시각 칸이 없거나(C172-DDL-2 전) 선점 뒤 엔진이면 종전 SET 그대로', async () => {
    const old = "status = 'sending', updated_at = NOW()";
    expect(await emailSendingSet({ row: { id: 'x', status: 'draft' } })).toBe(old);
    expect(await emailSendingSet({ claimed: true, row: { id: 'x', send_base_at: null } })).toBe(old);
    expect(await emailSendingSet({ row: { id: 'x', send_base_at: null } })).toBe(`send_base_at = NOW(), ${old}`);
  });
});

describe('청구 · 대행료', () => {
  it('대행료 라벨 = 프론트 「Team 대행료 넣기」가 채우는 글자와 같다', () => {
    expect(TEAM_FEE_LABEL).toBe('Team 한줄로 대행료');
    const fe = readFileSync(join(__dirname, '..', '..', '..', '..', 'frontend', 'src', 'components', 'Billing080Modal.tsx'), 'utf8');
    expect(fe).toContain(`const TEAM_FEE_LABEL = '${TEAM_FEE_LABEL}';`);
    expect(fe).toContain('setMLabel(TEAM_FEE_LABEL)');
  });
  it('달 꼴 YYYY-MM', () => {
    expect(isTeamBillingMonth('2026-12')).toBe(true);
    expect(isTeamBillingMonth('2026-13')).toBe(false);
    expect(isTeamBillingMonth('2026-1')).toBe(false);
    expect(isTeamBillingMonth(['2026-12'])).toBe(false);
  });
  it('공개 청구서 주소 = 기본 https://hanjul.ai · 메일 발송과 같은 함수', () => {
    const before = process.env.HANJUL_BASE_URL;
    try {
      delete process.env.HANJUL_BASE_URL;
      expect(invoiceViewUrl('ab12')).toBe('https://hanjul.ai/api/invoice-view/ab12');
      process.env.HANJUL_BASE_URL = 'https://stage.example.invalid//';
      expect(invoiceViewUrl('ab12')).toBe('https://stage.example.invalid/api/invoice-view/ab12');
    } finally {
      if (before === undefined) delete process.env.HANJUL_BASE_URL; else process.env.HANJUL_BASE_URL = before;
    }
    const s = src('utils/invoice-confirm.ts');
    expect(s).toContain('const viewUrl = invoiceViewUrl(token);');
    expect(s.match(/HANJUL_BASE_URL/g)).toHaveLength(1);
  });
});

describe('라우트 계약', () => {
  const r = src('routes/team-bridge.ts');
  it('문 넷 = 문지기 먼저 · 읽기 셋 = 회사 판정(Team 꺼짐 403) · 판정은 CT', () => {
    for (const [m, p] of [['post', '/v1/notice'], ['get', '/v1/campaigns'], ['post', '/v1/results'], ['get', '/v1/billing']]) {
      const at = r.indexOf(`teamBridgeInternalRoutes.${m}('${p}'`);
      expect(at, p).toBeGreaterThan(-1);
      const body = r.slice(at, r.indexOf('\n});', at));
      expect(body, p).toContain('if (!bridgeDoorOk(req, res)) return;');
      if (p !== '/v1/notice') expect(body, p).toContain('await readCompany(');
    }
    expect(r).toContain('res.status(403).json({ error: \'TEAM_BRIDGE_OFF\'');
    expect(r).toContain('await sendTeamNotice(req.body)');
    expect(r).toContain('await campaignsFor(companyId,');
    expect(r).toContain('await resultsFor(companyId, refs)');
    expect(r).toContain('await billingFor(companyId, req.query.month)');
  });
  it('Team 안내 문자 적재 = team-notice.ts 한 곳(team-notice 식별 칸을 쓰는 파일 하나)', () => {
    const n = src('utils/team-notice.ts');
    expect(TOKEN).toHaveLength(43);
    expect(n.match(/await sendPlatformNotice\(/g)).toHaveLength(1);   // ★ C176 한줄로 문자 CT
    expect(n).toContain("'team-notice'");
  });
});
