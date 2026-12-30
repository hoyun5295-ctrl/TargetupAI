/**
 * Team 한줄로 대리 작업 CT(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-4 · §25-5 B · §25-10)
 *
 * normalizeSendText = 「같은 글인가」를 두 저장소가 같은 규칙으로 판정하는 정규화 하나.
 *   Team `ct/execution.ts : normalizeSendText` 와 같은 규칙이고, 두 저장소가 같은 정답 표 파일
 *   (`__tests__/fixtures/team-normalize-golden.json` · 입력 → 정규화 글 → sha256)을 시험으로 지킨다.
 *   규칙 = NFC → 폭 없는 글자(U+200B ~ U+200D · U+FEFF) 지움 → 줄바꿈 CRLF · CR → LF → 광고 표기 떼기(`messageUtils.stripAdParts`
 *   = 맨 앞 (광고) · 맨 끝 무료수신거부 · 무료거부 줄) → 줄 끝 공백 지움 → 앞뒤 공백 지움.
 *   광고 표기를 떼는 까닭 = 한줄로AI 는 발송 글을 stripAdParts 를 지난 꼴로 저장한다(campaigns.message_content).
 *   Team 시안 글 · 대리 요청 몸에 (광고) · 무료거부 줄이 붙어 있으면 같은 글을 「다름」으로 판정한다(★1203 묶음 4 · 묶음 2 · 3 의 대조에도 같이 적용).
 *
 * 대리 접속(마) = 직원이 컨펌된 시안 하나를 고객사 관리자 계정으로 한줄로AI 화면에서 보내는 길.
 *   허가(team_proxy_grants) 줄의 상태를 바꾸는 여섯 길(열기 · 입장 · 발송 잡기 · 발송 판정 · 연장 · 닫기)은 모두 withGrantLock(회사) 안.
 *   허가 id = Team 이 정해 열기 몸에 싣는다(열기 답을 잃어도 Team 이 그 id 로 닫고 맞춘다 · Team 저장소 ct/proxy.openProxy).
 *   Team 꺼짐(스위치 끔 · 해지 = utils/team-bridge.teamBridgeOnSql) = 그 회사 허가를 열 · 쓸 · 늘릴 수 없다 — 잠금 안에서 보고,
 *     꺼졌으면 열린 허가를 모두 닫는다(revoked · 세션 끝 · closeIfOffInLock 한 곳 · 스위치 끄기(switchTeamBridge) · 열기 · 연장 · 넘기기 · 문지기 · 상태가 지난다).
 *     상태 문은 닫은 뒤에도 그 허가의 결말을 답한다(꺼지기 전에 나간 발송을 Team 이 집행으로 잇게 · 소재 그림 문은 거절).
 *   발송 결말 = 직접발송 일꾼의 종결(proxySendOutcome) — 큐 적재가 끝나기 전에는 잡기를 쥐고 기다린다.
 *   대리 토큰(proxyGrantId 있음)만 authenticate 의 한 줄에서 proxyGate 를 지난다 — 그 밖 토큰은 이 파일을 지나지 않는다.
 *   ⛔ 이 파일은 middlewares/auth · routes · team-produce · login-issue 를 import 하지 않는다(auth 가 이 파일을 import · 순환 금지).
 *      토큰 서명은 라우트가 넘긴 sign 함수 · 관리자 계정은 라우트가 produceUser 로 찾아 넘긴다.
 */
import { createHash, randomBytes, randomUUID } from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { query, withTransaction, type TxRun } from '../config/database';
import { stripAdParts } from './messageUtils';
import { endSessions, createUserSession, newSessionId, setSessionEndAt, type SessionEndReason } from './session-manager';
import { checkLoginOrigin, normalizeIp } from './geo-access';
import { recordAuditLog } from './audit-log';
import { isMissingSchemaError, migrationPendingBody } from './db-errors';
import { setTeamBridge, teamBridgeOnSql } from './team-bridge';

/** 표가 없을 때(DDL 전) 문이 돌려주는 안내 */
export const PROXY_DDL_HINT = 'team_proxy_grants · team_proxy_items 표(원장 C173-DDL-1)';

export function normalizeSendText(s: string): string {
  return stripAdParts(s.normalize('NFC').replace(/[​-‍﻿]/g, '').replace(/\r\n?/g, '\n')).replace(/[^\S\n]+$/gm, '').trim();
}

/** 정규화한 글의 sha256 hex(UTF-8) */
export function sendTextHash(s: string): string {
  return createHash('sha256').update(normalizeSendText(s), 'utf8').digest('hex');
}

// ───────────────────────── 상수 · 공통 ─────────────────────────

/** 이 프로세스가 뜰 때 만든 난수 — 발송 잡기 줄이 「옛 프로세스가 잡은 것」인지 가른다(B5) */
export const BOOT_ID = randomUUID();

/**
 * 이 프로세스에서 핸들러가 아직 도는 발송 잡기 — 잡기를 쓰기 전에 넣고(잡기가 다른 요청에 보이는 순간 이미 있음 · 4R #1) 핸들러가 답을 쓰는 순간 뺀다(DB 쓰기 없이 · 실패할 수 없음 · 3R).
 * 핸들러 끝 판정의 주인 = 이 표 + BOOT_ID(재시작 = 비어 있음). ponytail: 프로세스 하나(fork 1) 전제 · 여러 프로세스면 잡은 프로세스 표지로 넓힌다.
 */
const liveClaims = new Set<string>();
export const PROXY_APP_SOURCE = 'team-proxy';
export const ENTRY_WINDOW_SECONDS = 60;
export const GRANT_HOURS = 2;
export const ENTRY_FAIL_MESSAGE = '대신 작업 주소가 만료됐어요. Team 에서 다시 열어 주세요.';
export const PROXY_FORBIDDEN_MESSAGE = (label: string) => `대신 작업 중에는 할 수 없는 일이에요(${label})`;
export const PROXY_NOT_CONFIRMED_MESSAGE = '컨펌된 시안과 글이 달라요';
export const PROXY_SEND_BUSY_MESSAGE = '이 대신 작업으로 이미 보냈거나 보내는 중이에요';
export const PROXY_ENDED_MESSAGE = '이미 끝난 대신 작업이에요';

/** 그날 24:00 KST(다음 날 0시) — 허가 · 연장 끝 시각의 상한 */
const KST_MIDNIGHT_SQL = `((date_trunc('day', clock_timestamp() AT TIME ZONE 'Asia/Seoul') + interval '1 day') AT TIME ZONE 'Asia/Seoul')`;

export class ProxyRefusal extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/** Team 이 꺼진 회사(다리 문 공통 문장 · routes/team-bridge 의 다른 문과 같은 코드) */
const TEAM_OFF = () => new ProxyRefusal(403, 'TEAM_BRIDGE_OFF', '이 업체는 Team 한줄로 연결이 꺼져 있어요.');

/** 회사 잠금 — 허가 줄 상태를 바꾸는 길은 모두 이 트랜잭션 안(설계 B2) */
export async function withGrantLock<T>(companyId: string, work: (run: TxRun) => Promise<T>): Promise<T> {
  return withTransaction(async (run) => {
    await run(`SELECT pg_advisory_xact_lock(hashtext('team-proxy:' || $1::text))`, [companyId]);
    return work(run);
  });
}

/**
 * 잠금 안 — 그 회사 Team 이 꺼졌으면(teamBridgeOnSql 거짓) 열린 허가를 모두 닫고(revoked · 세션 끝) 참 · 켜졌으면 거짓.
 * 부른 쪽은 참이면 트랜잭션을 정상으로 끝낸 뒤(닫은 것이 남게) TEAM_OFF 를 던진다.
 */
async function closeIfOffInLock(run: TxRun, companyId: string): Promise<boolean> {
  if ((await run(`SELECT ${teamBridgeOnSql('$1')} AS team_on`, [companyId])).rows[0]?.team_on === true) return false;
  const open = await run(`SELECT id FROM team_proxy_grants WHERE company_id::text = $1 AND closed_at IS NULL`, [companyId]);
  for (const g of open.rows) await closeInLock(run, String(g.id), 'revoked');
  return true;
}

/** 잠금 밖에서 Team 꺼짐을 본 문(문지기 · 상태) — 잠금 안에서 다시 보고 닫는다 · 꺼졌으면 참 */
async function closeIfTeamOff(companyId: string): Promise<boolean> {
  return withGrantLock(companyId, (run) => closeIfOffInLock(run, companyId));
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** 세션 끄는 까닭 — 닫기 = 로그아웃 · 그 밖 = 만료 */
const sessionReasonOf = (closedReason: string): SessionEndReason => (closedReason === 'closed' ? 'logout' : 'expired');

// ───────────────────────── 문 갈래 표(PROXY_RULES) ─────────────────────────

export type ProxyKind = 'read' | 'prepare' | 'test' | 'send' | 'forbidden';
export type ProxyRule = readonly [method: string, path: string, kind: ProxyKind];
const READ: ProxyRule = ['GET', '*', 'read'];

/**
 * 라우터 접두어(app.ts 마운트 · 소문자) → { 막힘 안내에 쓰는 이름 · 규칙 }. 규칙은 위에서부터 처음 맞는 줄 · 맞는 줄 없음 = 금지.
 * 표에 없는 접두어 = 금지('/' 가 그 밖 전부를 받는다) · 계약 시험 = app.ts 의 모든 마운트 접두어가 이 표에 있음.
 * 쓰기 허용은 아래 적은 것만(캠페인 = 시험 · 준비 · 확정 /direct-send/commit 한 문) — 설계 B4 의 「캠페인 만들기 · 고치기 통과」를 좁힘:
 *   저장된 캠페인을 만들고 고치는 문은 저장된 글을 읽어 보내는 `/:id/send`(금지) 와만 이어지므로 대리 길에서 쓸 데가 없다.
 *   한 번에 보내는 `/direct-send` = 금지(★1203 Codex 1R) — 그 문은 send_phase 를 적지 않아(NULL) 일꾼의 종결로 결말을 가릴 수 없다.
 *   /commit 의 결말 = 직접발송 일꾼이 적재를 마치고 적은 종결(proxySendOutcome · 2R).
 */
export const PROXY_RULES: Readonly<Record<string, { label: string; rules: readonly ProxyRule[] }>> = {
  // 공개 · 무인증 · 기계 입구(대리 토큰이 쓸 일 없음)
  '/api/dm/v': { label: '공개 페이지', rules: [] },
  '/api/invoice-view': { label: '공개 페이지', rules: [] },
  '/api/pitch': { label: '공개 페이지', rules: [] },
  '/api/team-pitch/view': { label: '공개 페이지', rules: [] }, // ★1216 Team 제안 페이지(1분짜리 한 번 쓰는 주소)
  '/api/team-pitch': { label: '제안 페이지', rules: [] }, // ★1216 Team 제안 페이지 메뉴 · 주소(대리 길 = 금지 · 메뉴 안 보임)
  '/api/auth/identity/return': { label: '본인인증', rules: [] },
  '/api/cdp/ingest': { label: '연동 입구', rules: [] },
  '/api/cdp/webhook': { label: '연동 입구', rules: [] },
  '/api/cdp/webhook/custom': { label: '연동 입구', rules: [] },
  '/api/cafe24/webhook': { label: '연동 입구', rules: [] },
  '/api/naver-commerce/webhook': { label: '연동 입구', rules: [] },
  '/api/imweb/webhook': { label: '연동 입구', rules: [] },
  '/api/woocommerce/webhook': { label: '연동 입구', rules: [] },
  '/api/alimtalk/webhook': { label: '연동 입구', rules: [] },
  '/api/agency-approve': { label: '승인 링크', rules: [] },
  '/api/agency-unlock': { label: '승인 링크', rules: [] }, // ★1210 C183 직원 메일 속 암호 넣기 링크(대리 길 금지)
  '/api/charge-approve': { label: '승인 링크', rules: [] },
  '/api/journey-pause': { label: '승인 링크', rules: [] },
  '/api/manager-board': { label: '승인 링크', rules: [] },
  '/api/planner-recheck': { label: '승인 링크', rules: [] },
  '/api/autosend-stop': { label: '승인 링크', rules: [] },
  '/api/inbound-sms': { label: '연동 입구', rules: [] },
  '/api/outreach/v': { label: '공개 페이지', rules: [] },
  '/api/outreach/u': { label: '공개 페이지', rules: [] },
  '/api/public/marketing-diagnosis': { label: '공개 페이지', rules: [] },
  '/api/public/intro': { label: '공개 페이지', rules: [] },
  '/api/public/jbn': { label: '공개 페이지', rules: [] },
  '/api/public/visits': { label: '공개 페이지', rules: [] },
  '/c': { label: '공개 페이지', rules: [] },
  '/': { label: '이 화면', rules: [] },
  // 운영 · 관리 · 기계 작업
  '/api/admin': { label: '관리자 기능', rules: [] },
  '/api/admin/billing': { label: '관리자 기능', rules: [] },
  '/api/admin/sync': { label: '관리자 기능', rules: [] },
  '/api/admin/login-blocks': { label: '관리자 기능', rules: [] },
  '/api/admin/ops-records': { label: '관리자 기능', rules: [] },
  '/api/admin/marketing-diagnosis': { label: '관리자 기능', rules: [] },
  '/api/admin/companies/:id/plan-term': { label: '관리자 기능', rules: [] },
  '/api/admin/team-bridge': { label: '관리자 기능', rules: [] },
  '/api/admin/pitch': { label: '관리자 기능', rules: [] },
  '/api/admin/team-pitch': { label: '관리자 기능', rules: [] }, // ★1216 Team 제안 페이지 업체 켜기 · 외부 IP 허용 · 열람 기록
  '/api/admin/inbound': { label: '관리자 기능', rules: [] },
  '/api/admin/viral': { label: '관리자 기능', rules: [] },   // ★ 2026-12-07 §26-9 바이럴 업체 원장(슈퍼관리자)
  '/api/internal': { label: '관리자 기능', rules: [] },
  '/internal/team-bridge': { label: '관리자 기능', rules: [] },
  '/api/sync': { label: '연동 설정', rules: [] },
  '/api/bito-sync': { label: '연동 설정', rules: [] },
  '/api/sales-outreach': { label: '관리자 기능', rules: [] },
  '/api/sender-registration': { label: '발신번호 등록', rules: [] },
  // 대리 작업 길(설계 B4 · B6 · B8)
  '/api/auth': { label: '계정', rules: [['POST', '/page-view', 'prepare'], ['POST', '/sender-auth/verify', 'prepare'], READ] },
  '/api/auth/team-proxy': { label: '대신 작업', rules: [['GET', '/state', 'read'], ['POST', '/close', 'prepare']] },
  '/api/team-proxy': { label: '대신 작업', rules: [['POST', '/items', 'prepare']] },
  '/api/campaigns': {
    label: '캠페인',
    rules: [
      ['POST', '/test-send', 'test'],
      ['POST', '/direct-send/stage', 'prepare'],
      ['POST', '/direct-send/count', 'prepare'],
      ['POST', '/direct-send/commit', 'send'],
      READ,
    ],
  },
  '/api/upload': {
    label: '명단 올리기',
    rules: [
      ['POST', '/parse', 'prepare'], ['POST', '/mapping', 'prepare'], ['POST', '/validate-mapping', 'prepare'],
      ['POST', '/save', 'prepare'], ['POST', '/ai-map-columns', 'prepare'], READ,
    ],
  },
  '/api/upload/team-handoff': { label: '명단 올리기', rules: [READ] },
  '/api/customers': {
    label: '고객 관리',
    rules: [
      ['POST', '/filter', 'prepare'], ['POST', '/filter-count', 'prepare'], ['POST', '/extract', 'prepare'],
      ['POST', '/extractions/:id/search', 'prepare'], ['POST', '/extractions/:id/remove', 'prepare'],
      ['POST', '/extractions/:id/rows', 'prepare'], ['POST', '/extractions/:id/callback', 'prepare'], READ,
    ],
  },
  '/api/targets': { label: '대상 고르기', rules: [['POST', '/extract', 'prepare'], ['POST', '/count', 'prepare'], ['POST', '/recipients', 'prepare'], READ] },
  '/api/saved-segments': { label: '저장한 대상', rules: [['POST', '/:id/preview', 'prepare'], READ] },
  '/api/send-checks': { label: '발송 점검', rules: [['POST', '/spell', 'prepare'], READ] },
  '/api/mms-images': { label: '이미지', rules: [['POST', '/upload', 'prepare'], READ] },
  '/api/assets': { label: '소재 보관함', rules: [['POST', '/upload', 'prepare'], READ] },
  '/api/image-studio': {
    label: '이미지 스튜디오',
    rules: [
      ['POST', '/trial/request', 'forbidden'], ['POST', '/logo/use', 'forbidden'],
      ['POST', '*', 'prepare'], ['DELETE', '/temp/:tempid', 'prepare'], READ,
    ],
  },
  // 그 밖 = 읽기만
  '/api/companies/plan-term': { label: '요금제', rules: [READ] },
  '/api/companies': { label: '회사 설정', rules: [READ] },
  '/api/onboarding': { label: '시작 안내', rules: [READ] },
  '/api/help': { label: '도움말', rules: [READ] },
  '/api/agency-send': { label: '대행발송', rules: [READ] },
  '/api/send-policy': { label: '발송 정책', rules: [READ] },
  '/api/insight': { label: '인사이트', rules: [READ] },
  '/api/product-insight': { label: '인사이트', rules: [READ] },
  '/api/inbox': { label: '상담함', rules: [READ] },
  '/api/campaign-split': { label: '나눠 보내기', rules: [READ] },
  '/api/benchmark': { label: '벤치마크', rules: [READ] },
  '/api/plans/proposal': { label: '요금제', rules: [READ] },
  '/api/plans': { label: '요금제', rules: [READ] },
  '/api/ai': { label: 'AI 기능', rules: [READ] },
  '/api/ai-line': { label: 'AI 기능', rules: [READ] },
  '/api/ai-memory': { label: 'AI 기능', rules: [READ] },
  '/api/ai-usage': { label: 'AI 기능', rules: [READ] },
  '/api/analysis': { label: '분석', rules: [READ] },
  '/api/v1/results': { label: '발송 결과', rules: [READ] },
  '/api/unsubscribes': { label: '수신거부', rules: [READ] },
  '/api/address-books': { label: '주소록', rules: [READ] },
  '/api/balance': { label: '충전 · 잔액', rules: [READ] },
  '/api/agent-charge-orders': { label: '충전 · 잔액', rules: [READ] },
  '/api/marketing-planner': { label: '마케팅 플래너', rules: [READ] },
  '/api/marketing-diagnosis': { label: '마케팅 진단', rules: [READ] },
  '/api/payments': { label: '결제', rules: [READ] },
  '/api/test-contacts': { label: '테스트 번호', rules: [READ] },
  '/api/sms-templates': { label: '문자 템플릿', rules: [READ] },
  '/api/auto-campaigns': { label: '자동 캠페인', rules: [READ] },
  '/api/campaign-agency': { label: '캠페인 대행', rules: [READ] },
  '/api/cdp': { label: '연동 설정', rules: [READ] },
  '/api/cafe24': { label: '연동 설정', rules: [READ] },
  '/api/naver-commerce': { label: '연동 설정', rules: [READ] },
  '/api/imweb': { label: '연동 설정', rules: [READ] },
  '/api/popbill': { label: '연동 설정', rules: [READ] },
  '/api/godo': { label: '연동 설정', rules: [READ] },
  '/api/woocommerce': { label: '연동 설정', rules: [READ] },
  '/api/makeshop': { label: '연동 설정', rules: [READ] },
  '/api/sns': { label: 'SNS 게시', rules: [READ] },
  '/api/email': { label: '이메일', rules: [READ] },
  '/api/alimtalk': { label: '알림톡', rules: [READ] },
  '/api/gateway-templates': { label: '템플릿', rules: [READ] },
  '/api/pay-mappings': { label: '결제 연동', rules: [READ] },
  '/api/dm': { label: '모바일 DM', rules: [READ] },
  '/api/event-campaigns': { label: '이벤트', rules: [READ] },
  '/api/design': { label: '디자인', rules: [READ] },
  '/api/line-templates': { label: '템플릿', rules: [READ] },
  '/api/mall-products': { label: '상품', rules: [READ] },
  '/api/manage/users': { label: '사용자 관리', rules: [READ] },
  '/api/manage/callbacks': { label: '회신번호 관리', rules: [READ] },
  '/api/manage/scheduled': { label: '예약 관리', rules: [READ] },
  '/api/manage/stats': { label: '통계', rules: [READ] },
  '/api/spam-filter': { label: '스팸 검사', rules: [READ] },
  '/api/spam-fix': { label: '스팸 문안 고치기', rules: [READ] },   // ★1222 C202(대리 길 = 보기만 · 고치기 = 시험 문자가 나가므로 그 사람 계정)
  // ★ 2026-12-07 §26-8 숏츠 CF · §26-9 바이럴 작업지시서 = 읽기만(시안 · 마무리 = 차감 · 짜기 = AI 호출 · PDF = 내려받기 · 대리 길에서 쓸 데 없음)
  '/api/video-cf': { label: '숏츠 CF', rules: [READ] },
  '/api/audio-studio': { label: '음원 스튜디오', rules: [READ] },   // ★1228 C214(대리 길 = 보기만 · 만들기 = 그 사람 계정)
  '/api/event-pages': { label: '행사 페이지', rules: [READ] },   // ★1221 C199 행사 페이지 스튜디오(대리 길 = 보기만 · 만들기 · 받기 = 그 사람 계정)
  '/api/viral': { label: '바이럴 작업지시서', rules: [READ] },
};

/** 읽기라도 막는 꼴 — 내려받기 · 내보내기 · PDF · 외부 연동 승인 · 파일 묶음 */
const READ_FORBIDDEN_RE = /(^|\/)([^/]*(export|download)[^/]*|pdf|oauth|file|[^/]+\.(xlsx|xls|csv|zip|pdf))(\/|$)/i;

const segRe = (p: string) => p.split('/').map((s) => (s.startsWith(':') ? '[^/]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/');
const COMPILED = Object.entries(PROXY_RULES)
  .map(([prefix, v]) => ({
    prefix,
    label: v.label,
    re: prefix === '/' ? /^(?=\/)/ : new RegExp(`^${segRe(prefix)}(?=/|$)`),
    weight: prefix === '/' ? 0 : prefix.split('/').length,
    rules: v.rules.map(([m, p, k]) => ({ m, k, re: p === '*' ? /^/ : new RegExp(`^${segRe(p)}$`) })),
  }))
  .sort((a, b) => b.weight - a.weight || b.prefix.length - a.prefix.length);

/** 경로(쿼리 뺀 원래 주소) · 방식 → 갈래 · 이름. express 와 같이 대소문자 무시 · 끝 슬래시 하나 무시 · 그 밖 꼴(겹 슬래시 등)은 표에 안 맞아 금지 */
export function classifyProxyRequest(method: string, rawPath: string): { kind: ProxyKind; label: string; doorKey: string } {
  let p = rawPath.toLowerCase();
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  const m = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  const hit = COMPILED.find((c) => c.re.test(p)) ?? COMPILED.find((c) => c.prefix === '/')!;
  const rel = p.replace(hit.re, '') || '/';
  const doorKey = `${m} ${p}`;
  for (const r of hit.rules) {
    if (r.m !== m && r.m !== '*') continue;
    if (!r.re.test(rel)) continue;
    if (r.k === 'read' && READ_FORBIDDEN_RE.test(p)) return { kind: 'forbidden', label: '내려받기', doorKey };
    return { kind: r.k, label: hit.label, doorKey };
  }
  return { kind: 'forbidden', label: hit.label, doorKey };
}

// ───────────────────────── 발송 문 표(PROXY_SEND_DOORS) ─────────────────────────

export interface ProxySendDoor {
  /** 받는 사람에게 가는 글 칸 중 문자열 칸 */
  text: readonly string[];
  /** 받는 사람에게 가는 글 칸 중 JSON 칸(문자열이면 파싱) */
  json: readonly string[];
  /** 받는 사람 글이 아닌 칸(시험 = 핸들러 몸 구조 분해 칸 = text ∪ json ∪ other) */
  other: readonly string[];
  images: string;
  /** 문지기가 잡기 뒤 값을 덮어쓰는 칸 = 발송 기록 campaigns.campaign_name */
  tagField: string;
}

const COMMIT_TEXT = ['message', 'subject', 'alimtalkTemplateCode', 'alimtalkNextContents', 'alimtalkNextSubject'] as const;
const COMMIT_JSON = ['kakaoAttachmentJson', 'kakaoCarouselJson', 'alimtalkVariableMap', 'alimtalkButtonJson'] as const;

/** 발송 갈래 문 = 보낼 글이 요청 몸에 실린 문 · 결말을 직접발송 일꾼의 종결로 가릴 수 있는 문만(설계 25-13 ② · brand-send · 이메일 · DM · 한 번에 보내는 /direct-send = 금지) */
export const PROXY_SEND_DOORS: Readonly<Record<string, ProxySendDoor>> = {
  'POST /api/campaigns/direct-send/commit': {
    text: COMMIT_TEXT,
    json: COMMIT_JSON,
    other: [
      'stagingId', 'msgType', 'callback', 'sendChannel', 'adEnabled', 'scheduled', 'scheduledAt', 'splitEnabled', 'splitCount',
      'splitIntervalMinutes', 'useIndividualCallback', 'individualCallbackColumn', 'mmsImagePaths', 'dedupEnabled', 'unsubFilterEnabled',
      'kakaoBubbleType', 'kakaoSenderKey', 'kakaoTargeting', 'kakaoResendType', 'alimtalkNextType', 'fallbackIndividualCallback', 'signature', 'sendType', 'campaignName',
    ],
    images: 'mmsImagePaths',
    tagField: 'campaignName',
  },
};

/**
 * 대리 발송 결말 한 곳(★1203 Codex 2R #1 · 3R) — 결말을 중간 단계 낱말이 아니라 종결을 쓰는 쪽이 남긴 사실로 가린다:
 *   캠페인 없음 = 핸들러가 끝났으면(handlerEnded = 끝 표시 있음 · 잡은 프로세스가 사라짐) released · 아직 도는 중이면 pending(캠페인을 만들기 전일 수 있음)
 *   활성화 실패(send_phase failed) = released
 *   일꾼 종결(send_phase sent) — status failed(direct-send-worker 종결 = 적재 합계 0) · cancelled(cancel-settle.settleCancelOutcome = 큐를 떠난 행이 0 일 때만 ·
 *     하나라도 떠났으면 completed) = 아무것도 나가지 않음 = released(잡기 풀기 · 같은 판 다시 보낼 수 있음) / 그 밖 = 나감 = sent
 *   그 밖(preparing · queued · processing = 큐 적재가 끝나기 전) = pending(잡기를 쥔 채 다음 상태 조회가 다시 판정)
 */
export function proxySendOutcome(
  c: { send_phase: string | null; status: string | null } | undefined, handlerEnded: boolean,
): 'sent' | 'released' | 'pending' {
  if (!c) return handlerEnded ? 'released' : 'pending';
  if (c.send_phase === 'failed') return 'released';
  if (c.send_phase === 'sent') return c.status === 'failed' || c.status === 'cancelled' ? 'released' : 'sent';
  return 'pending';
}

// ───────────────────────── 발송 지문 ─────────────────────────

const isBlank = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0);

/** 키 정렬 정규 직렬화 */
function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}

function textValue(v: unknown): string {
  if (isBlank(v)) return '';
  return typeof v === 'string' ? normalizeSendText(v) : canonicalJson(v);
}

function jsonValue(v: unknown): string {
  let x = v;
  if (typeof x === 'string') {
    const t = x.trim();
    if (!t) return '';
    try { x = JSON.parse(t); } catch { return normalizeSendText(t); }
  }
  return isBlank(x) ? '' : canonicalJson(x);
}

/** 문 하나의 글 칸 전부 → 지문(칸 이름과 값의 경계를 지킴 · 빈 값은 모두 "") */
export function sendFingerprint(door: ProxySendDoor, body: Record<string, unknown>): string {
  const pairs: Array<[string, string]> = [
    ...door.text.map((k): [string, string] => [k, textValue(body[k])]),
    ...door.json.map((k): [string, string] => [k, jsonValue(body[k])]),
  ];
  return sha256(JSON.stringify(pairs));
}

/** 이미지 칸 장 수 — 배열 = 값 있는 칸 수 · 빈 값 = 0 · 그 밖 꼴 = NaN(어떤 장 수와도 다름) */
export function imageCountOf(v: unknown): number {
  if (isBlank(v)) return 0;
  return Array.isArray(v) ? v.filter((x) => !isBlank(x)).length : NaN;
}

export interface ProxyConfirmed { text: string; subject: string; imageCount: number; textHash: string; sendAt: string | null; recipients: number | null; title: string }

/** 요청 몸이 컨펌된 시안과 같은 글인가 — 컨펌 쪽 = 글 → message · 제목 → subject · 그 밖 글 칸 = 빈 값 */
export function sendCheck(door: ProxySendDoor, body: Record<string, unknown>, confirmed: ProxyConfirmed): boolean {
  const want = sendFingerprint(door, { message: confirmed.text, subject: confirmed.subject });
  if (sendFingerprint(door, body) !== want) return false;
  return imageCountOf(body[door.images]) === confirmed.imageCount;
}

/** 발송 기록 이름 = 표지 머리 「[Team 잡기 id 앞 8자]」(15자) + 공백 + 판 제목 앞 150자 → /commit 저장 규칙(trim · 200자)을 미리 적용 */
export function proxySendTag(title: string, claimId: string): string {
  const head = proxyTagHead(claimId);
  const t = Array.from(String(title ?? '').replace(/\s+/g, ' ').trim()).slice(0, 150).join('');
  return `${head} ${t}`.trim().slice(0, 200);
}
export const proxyTagHead = (claimId: string) => `[Team ${claimId.slice(0, 8)}]`;
/**
 * 허가(별칭 pg) 잡기의 발송 캠페인 id — 한 곳(★1203 Team 4R #2 · 한줄로AI 4R #2): 그 허가의 관리자가 만들고 이름 머리 = 그 잡기 표지(proxyTagHead 와 같은 글)인
 * 캠페인 가운데 가장 먼저 만든 하나. 표지는 잡을 때 생기는 난수라 그보다 앞선 캠페인은 없고, 뒤에 같은 이름을 다시 쓴 일반 발송은 첫 것이 아니다.
 * settleClaim(결말 판정) · proxyCampaignSql(다리 목록 표지)이 이 식 하나를 쓴다.
 */
const claimCampaignIdSql = (pg: string) =>
  `(SELECT c2.id FROM campaigns c2 WHERE c2.company_id = ${pg}.company_id AND c2.created_by = ${pg}.admin_user_id
       AND left(c2.campaign_name, 15) = '[Team ' || left(${pg}.send_claim_id::text, 8) || ']'
     ORDER BY c2.created_at, c2.id LIMIT 1)`;
/**
 * 캠페인 행(별칭 c)이 대신 작업 발송인가 = 어느 허가 잡기의 캠페인(claimCampaignIdSql)인가. 문지기가 이름을 쓰는 순간부터 참 = 발송 참조 기록(settleClaim) 전에도 ·
 * 잡기가 풀린(released) 캠페인은 실패 · 취소라 목록에 없다.
 */
export const proxyCampaignSql = (c: string) =>
  `EXISTS (SELECT 1 FROM team_proxy_grants pg WHERE pg.company_id = ${c}.company_id AND pg.admin_user_id = ${c}.created_by
     AND pg.send_claim_id IS NOT NULL AND ${claimCampaignIdSql('pg')} = ${c}.id)`;

// ───────────────────────── 열기(B2) ─────────────────────────

export interface OpenGrantInput {
  /** Team 이 정한 허가 id(같은 id 둘째 열기 = PK 충돌 500 · Team 은 「답 모름」으로 받아 그 id 로 맞춘다) */
  grantId: string;
  companyId: string;
  adminUserId: string;
  staffId: string;
  staffName: string;
  versionId: string;
  channel: string;
  confirmed: { text: string; subject?: string | null; imageCount: number; sendAt: string | null; recipients: number | null; title: string };
  expiresAt: string;
  staffIp: string;
}

export async function openGrant(input: OpenGrantInput): Promise<{ grantId: string; code: string; expiresAt: string }> {
  const ip = normalizeIp(input.staffIp);
  if (!ip) throw new ProxyRefusal(400, 'BAD_INPUT', '직원 IP 꼴이 아니에요.');
  const requested = Date.parse(input.expiresAt);
  if (!Number.isFinite(requested)) throw new ProxyRefusal(400, 'BAD_INPUT', '끝 시각 꼴이 아니에요.');
  const code = randomBytes(32).toString('base64url');
  const confirmed: ProxyConfirmed = {
    text: normalizeSendText(input.confirmed.text),
    subject: normalizeSendText(input.confirmed.subject ?? ''),
    imageCount: input.confirmed.imageCount,
    textHash: sendTextHash(input.confirmed.text),
    sendAt: input.confirmed.sendAt,
    recipients: input.confirmed.recipients,
    title: input.confirmed.title,
  };
  const opened = await withGrantLock(input.companyId, async (run) => {
    if (await closeIfOffInLock(run, input.companyId)) return null;
    const busy = await run(
      `SELECT 1 FROM team_proxy_grants WHERE company_id = $1 AND closed_at IS NULL AND expires_at > clock_timestamp() LIMIT 1`,
      [input.companyId],
    );
    if (busy.rows.length) throw new ProxyRefusal(409, 'PROXY_BUSY', '다른 분이 대신 작업 중이에요.');
    const sent = await run(
      `SELECT 1 FROM team_proxy_grants WHERE company_id = $1 AND team_version_id = $2 AND send_state IN ('running', 'sent') LIMIT 1`,
      [input.companyId, input.versionId],
    );
    if (sent.rows.length) throw new ProxyRefusal(409, 'PROXY_VERSION_SENT', '이 시안은 이미 대신 보냈거나 보내는 중이에요.');
    const r = await run(
      `INSERT INTO team_proxy_grants
         (id, company_id, admin_user_id, team_staff_id, team_staff_name, team_version_id, channel, confirmed,
          opened_at, expires_at, entry_code_hash, entry_ip)
       VALUES ($11, $1, $2, $3, $4, $5, $6, $7::jsonb, clock_timestamp(),
               least($8::timestamptz, clock_timestamp() + interval '${GRANT_HOURS} hours', ${KST_MIDNIGHT_SQL}), $9, $10)
       RETURNING id, expires_at, expires_at > clock_timestamp() AS alive`,
      [input.companyId, input.adminUserId, input.staffId, input.staffName, input.versionId, input.channel,
        JSON.stringify(confirmed), new Date(requested).toISOString(), sha256(code), ip, input.grantId],
    );
    const row = r.rows[0];
    if (!row.alive) throw new ProxyRefusal(400, 'BAD_INPUT', '끝 시각이 이미 지났어요.');
    // 같은 허가 id 둘째 열기 = PK 충돌로 던짐(500) · Team 은 거절이 아닌 「답 모름」으로 받아 거울 줄을 지우지 않고 상태 조회로 맞춘다
    return { grantId: String(row.id), code, expiresAt: new Date(row.expires_at).toISOString() };
  });
  if (!opened) throw TEAM_OFF();
  return opened;
}

// ───────────────────────── 입장(B3) ─────────────────────────

export interface ProxyTokenPayload {
  userId: string; companyId: string; userType: 'company_admin' | 'company_user'; loginId: string; sessionId: string; proxyGrantId: string;
}

/**
 * 입장 코드 → 대리 세션 · 토큰. 성공 = { token, grant } / 실패 = ProxyRefusal(401 · ENTRY_FAIL_MESSAGE) 또는 국외 차단 403.
 * 세션 쓰기(끝내기 · 만들기)와 코드 소비가 같은 잠금 트랜잭션 연결 하나 · 커밋이 확인된 뒤에만 토큰을 낸다.
 */
export async function enterGrant(params: {
  code: string;
  req: Request;
  /**
   * 라우트가 넘김(middlewares/auth generateToken) · 토큰 끝 = 그날 24:00 KST(허가 끝 · 연장 끝의 상한).
   * 실제 끝은 세션 줄(= 허가 끝 · 연장이 같이 늘림)과 문지기의 허가 판정이 정한다.
   */
  sign: (payload: ProxyTokenPayload, tokenExpiresAt: Date) => string;
  /** DB users.user_type → 토큰 역할값(login-issue tokenUserType) */
  userTypeOf: (dbUserType: unknown) => 'company_admin' | 'company_user';
}): Promise<{ token: string; grantId: string; companyId: string; userId: string; expiresAt: string }> {
  const code = String(params.code ?? '');
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw new ProxyRefusal(401, 'PROXY_ENTRY_FAILED', ENTRY_FAIL_MESSAGE);
  const hash = sha256(code);
  const found = await query(
    `SELECT g.id, g.company_id, g.admin_user_id, u.login_id, u.user_type
       FROM team_proxy_grants g JOIN users u ON u.id = g.admin_user_id
      WHERE g.entry_code_hash = $1`,
    [hash],
  );
  const g = found.rows[0];
  if (!g) throw new ProxyRefusal(401, 'PROXY_ENTRY_FAILED', ENTRY_FAIL_MESSAGE);
  const ip = normalizeIp(params.req.ip) ?? '';
  const origin = await checkLoginOrigin({
    ip: params.req.ip, userAgent: String(params.req.headers['user-agent'] || ''),
    userId: String(g.admin_user_id), companyId: String(g.company_id), appSource: PROXY_APP_SOURCE,
  });
  if (origin.status === 'geo_blocked') throw new ProxyRefusal(403, 'GEO_BLOCKED', origin.message);

  const sessionId = newSessionId();
  const issued = await withGrantLock(String(g.company_id), async (run) => {
    const u = await run(
      `UPDATE team_proxy_grants
          SET entry_used_at = now(), session_id = $2
        WHERE entry_code_hash = $1 AND entry_used_at IS NULL AND closed_at IS NULL
          AND expires_at > clock_timestamp() AND opened_at > clock_timestamp() - interval '${ENTRY_WINDOW_SECONDS} seconds'
          AND entry_ip = $3
        RETURNING id, expires_at, extract(epoch FROM (expires_at - now())) / 60 AS minutes_left, ${KST_MIDNIGHT_SQL} AS day_end`,
      [hash, sessionId, ip],
    );
    const row = u.rows[0];
    if (!row) throw new ProxyRefusal(401, 'PROXY_ENTRY_FAILED', ENTRY_FAIL_MESSAGE);
    await endSessions({ query: run }, "user_id = $1 AND app_source = 'team-proxy'", [String(g.admin_user_id)], 'expired');
    const expiresAt = new Date(row.expires_at);
    const token = params.sign({
      userId: String(g.admin_user_id), companyId: String(g.company_id), userType: params.userTypeOf(g.user_type),
      loginId: String(g.login_id), sessionId, proxyGrantId: String(row.id),
    }, new Date(row.day_end));
    await createUserSession({
      sessionId, userId: String(g.admin_user_id), token, appSource: PROXY_APP_SOURCE, req: params.req,
      expiresInMinutes: Number(row.minutes_left), companyId: String(g.company_id),
    }, { query: run });
    return { token, grantId: String(row.id), expiresAt: expiresAt.toISOString() };
  });
  await recordAuditLog({
    actorUserId: String(g.admin_user_id), action: 'team_proxy_enter', targetType: 'team_proxy_grant', targetId: issued.grantId,
    details: { companyId: String(g.company_id) }, req: params.req,
  });
  return { ...issued, companyId: String(g.company_id), userId: String(g.admin_user_id) };
}

// ───────────────────────── 문지기(B4) ─────────────────────────

const GATED = Symbol('teamProxyGated');

/** 대리 토큰이 단 요청의 허가 — 라우트(상태 · 닫기 · 소재)가 읽는다 */
export function proxyGrantOf(req: Request): string | null {
  const v = (req as any).user?.proxyGrantId;
  return typeof v === 'string' && v ? v : null;
}

const forbid = (res: Response, label: string) =>
  res.status(403).json({ success: false, code: 'PROXY_FORBIDDEN', error: PROXY_FORBIDDEN_MESSAGE(label) });

/**
 * authenticate 가 세션 확인 뒤 proxyGrantId 있는 토큰에서만 부른다. 한 요청에 여러 번 불려도 한 번만 판정한다.
 * 허가가 닫힘 · 만료 · 세션 · 회사 · 관리자가 토큰과 다름 = 세션 끝 · 401 SESSION_ENDED.
 */
export async function proxyGate(
  req: Request, res: Response, next: NextFunction,
  decoded: { userId: string; companyId?: string; sessionId?: string; proxyGrantId?: string },
): Promise<unknown> {
  if ((req as any)[GATED]) return next();
  (req as any)[GATED] = true;
  try {
    const grantId = String(decoded.proxyGrantId ?? '');
    const g = (await query(
      `SELECT id, company_id, admin_user_id, session_id, confirmed, closed_at, expires_at > clock_timestamp() AS alive,
              ${teamBridgeOnSql('team_proxy_grants.company_id::text')} AS team_on
         FROM team_proxy_grants WHERE id::text = $1`,
      [grantId],
    )).rows[0];
    // Team 연결이 꺼진 회사 = 열린 허가를 닫고(세션도) 이 요청은 세션 끝
    if (g && !g.closed_at && g.team_on !== true) await closeIfTeamOff(String(g.company_id));
    if (!g || g.closed_at || !g.alive || g.team_on !== true || String(g.session_id) !== String(decoded.sessionId)
      || String(g.company_id) !== String(decoded.companyId) || String(g.admin_user_id) !== String(decoded.userId)) {
      await endSessions({ query }, 'id = $1', [String(decoded.sessionId)], 'expired').catch(() => 0);
      return res.status(401).json({ error: '대신 작업이 끝났어요.', forceLogout: true, code: 'SESSION_ENDED', reason: 'expired' });
    }
    const path = req.originalUrl.split('?')[0];
    const c = classifyProxyRequest(req.method, path);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.once('close', () => {
        void recordAuditLog({
          actorUserId: decoded.userId, action: 'team_proxy_request', targetType: 'team_proxy_grant', targetId: grantId,
          details: { method: req.method, path, kind: c.kind, status: res.statusCode, finished: res.writableFinished }, req,
        });
      });
    }
    if (c.kind === 'forbidden') return forbid(res, c.label);
    if (c.kind !== 'send') return next();
    const door = PROXY_SEND_DOORS[c.doorKey];
    if (!door) return forbid(res, c.label);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    if (!sendCheck(door, body, g.confirmed as ProxyConfirmed)) {
      return res.status(403).json({ success: false, code: 'PROXY_NOT_CONFIRMED', error: PROXY_NOT_CONFIRMED_MESSAGE });
    }
    const claimId = await claimSend(String(g.company_id), grantId, c.doorKey);
    if (!claimId) return res.status(409).json({ success: false, code: 'PROXY_SEND_BUSY', error: PROXY_SEND_BUSY_MESSAGE });
    body[door.tagField] = proxySendTag((g.confirmed as ProxyConfirmed).title, claimId);
    req.body = body;
    const end = res.end.bind(res);
    let done = false;
    (res as any).end = (...args: any[]) => {
      const out = end(...args);
      if (!done) { done = true; liveClaims.delete(claimId); void finishSend(claimId); }
      return out;
    };
    return next();
  } catch (err: any) {
    if (isMissingSchemaError(err)) return res.status(503).json(migrationPendingBody(PROXY_DDL_HINT));
    console.error('[team-proxy] 문지기 오류:', err?.message);
    return res.status(500).json({ success: false, error: '대신 작업 확인 중 오류가 났어요. 잠시 뒤 다시 시도해 주세요.' });
  }
}

// ───────────────────────── 발송 잡기 · 판정(B4 ② · B5) ─────────────────────────

export async function claimSend(companyId: string, grantId: string, doorKey: string): Promise<string | null> {
  const claimId = randomUUID();
  // 도는 중 표시 = 잡기를 커밋하기 전(커밋된 잡기를 읽은 상태 조회가 「핸들러 끝」으로 보지 않게 · 4R #1) · 잡지 못함 · 오류 = 바로 뺌
  liveClaims.add(claimId);
  try {
    const got = await withGrantLock(companyId, async (run) => {
      if (await closeIfOffInLock(run, companyId)) return false;
      const r = await run(
        `UPDATE team_proxy_grants
            SET send_state = 'running', send_claimed_at = now(), send_claim_id = $2, send_claim_boot = $3, send_door = $4, send_ended_at = NULL
          WHERE id = $1 AND closed_at IS NULL AND send_state = 'none' AND expires_at > clock_timestamp()`,
        [grantId, claimId, BOOT_ID, doorKey],
      );
      return (r.rowCount ?? 0) > 0;
    });
    if (!got) liveClaims.delete(claimId);
    return got ? claimId : null;
  } catch (err) {
    liveClaims.delete(claimId);
    throw err;
  }
}

/** 핸들러가 답을 쓴 순간 한 번 — 끝 표시 뒤 판정(실패는 삼킴 · 다음 grantState 가 다시 판정) */
export async function finishSend(claimId: string): Promise<void> {
  try {
    const r = await query(`SELECT company_id FROM team_proxy_grants WHERE send_claim_id = $1`, [claimId]);
    const companyId = r.rows[0]?.company_id;
    if (!companyId) return;
    await withGrantLock(String(companyId), (run) =>
      run(`UPDATE team_proxy_grants SET send_ended_at = now() WHERE send_claim_id = $1 AND send_state = 'running'`, [claimId]));
    await settleClaim(String(companyId), claimId);
  } catch (err: any) {
    console.error('[team-proxy] 발송 판정 실패(다음 상태 조회가 다시 판정):', err?.message);
  }
}

/**
 * 발송 결과 판정 한 곳 — 그 잡기의 캠페인(claimCampaignIdSql)의 결말(proxySendOutcome) · sent = 기록 · 닫음 / released = 잡기 풀기 / pending = 그대로.
 * 핸들러 끝 = 잡은 프로세스가 이 프로세스가 아님(재시작으로 사라짐) 또는 이 프로세스에서 그 핸들러가 이미 답을 씀(liveClaims) — DB 끝 표시 쓰기가 실패해도 같다.
 * 핸들러 끝은 캠페인 조회보다 먼저 읽는다(4R #1): 끝났으면 그 핸들러가 만든 캠페인은 답을 쓰기 전에 커밋됐다 = 뒤에 시작한 조회가 본다 ·
 * 조회하는 사이에 끝나면 이번 판정은 「도는 중」(pending) · 핸들러 끝의 finishSend 가 다시 판정한다.
 */
export async function settleClaim(companyId: string, claimId: string): Promise<'sent' | 'released' | 'pending' | 'none'> {
  return withGrantLock(companyId, async (run) => {
    const g = (await run(
      `SELECT id, send_door, session_id, closed_at, closed_reason, send_claim_boot FROM team_proxy_grants
        WHERE send_claim_id = $1 AND send_state = 'running' FOR UPDATE`,
      [claimId],
    )).rows[0];
    if (!g) return 'none';
    const handlerEnded = g.send_claim_boot !== BOOT_ID || !liveClaims.has(claimId);
    const ref = PROXY_SEND_DOORS[String(g.send_door)] ? (await run(
      `SELECT c.id, c.send_phase, c.status FROM team_proxy_grants pg JOIN campaigns c ON c.id = ${claimCampaignIdSql('pg')} WHERE pg.id = $1`,
      [g.id],
    )).rows[0] : undefined;
    const outcome = proxySendOutcome(ref, handlerEnded);
    if (outcome === 'pending') return 'pending';
    if (outcome === 'released') {
      await run(
        `UPDATE team_proxy_grants SET send_state = 'none', send_claimed_at = NULL, send_claim_id = NULL, send_claim_boot = NULL,
                send_door = NULL, send_ended_at = NULL
          WHERE id = $1`,
        [g.id],
      );
      return 'released';
    }
    await run(`INSERT INTO team_proxy_items (grant_id, kind, ref_type, ref) VALUES ($1, 'send', 'campaign', $2)`, [g.id, String(ref.id)]);
    await run(
      `UPDATE team_proxy_grants SET send_state = 'sent', closed_at = COALESCE(closed_at, clock_timestamp()),
              closed_reason = COALESCE(closed_reason, 'sent')
        WHERE id = $1`,
      [g.id],
    );
    if (g.session_id) await endSessions({ query: run }, 'id = $1', [String(g.session_id)], sessionReasonOf(String(g.closed_reason ?? 'sent')));
    return 'sent';
  });
}

// ───────────────────────── 상태 · 닫기 · 연장 · 넘긴 것 ─────────────────────────

/** 허가를 닫고 그 세션을 끝낸다(잠금 안에서 부름) — 이미 닫힌 허가 = 0 */
async function closeInLock(run: TxRun, grantId: string, reason: 'expired' | 'closed' | 'revoked'): Promise<number> {
  const r = await run(
    `UPDATE team_proxy_grants SET closed_at = clock_timestamp(), closed_reason = $2
      WHERE id = $1 AND closed_at IS NULL RETURNING session_id`,
    [grantId, reason],
  );
  const sid = r.rows[0]?.session_id;
  if (sid) await endSessions({ query: run }, 'id = $1', [String(sid)], sessionReasonOf(reason));
  return r.rowCount ?? 0;
}

export interface GrantState {
  id: string; companyId: string; staffName: string; versionId: string; channel: string; confirmed: ProxyConfirmed;
  openedAt: string; expiresAt: string; extended: boolean; entered: boolean; sendState: 'none' | 'running' | 'sent';
  closedAt: string | null; closedReason: string | null; sends: Array<{ refType: string; ref: string }>;
  /** 이 상태를 읽은 DB 시각 — Team 거울이 더 새 값만 받는 기준 */
  asOf: string;
  /** 읽을 때 Team 이 켜져 있었나 — 꺼짐 = 허가는 이미 닫음 · 상태만 답하고 소재 그림은 주지 않는다 */
  teamOn: boolean;
}

/**
 * 허가 상태 — Team 꺼짐이면 열린 허가를 먼저 닫고(closeIfTeamOff · 결말은 그대로 답한다 = 꺼지기 전에 나간 발송을 Team 이 잇는다 · 2R #2),
 * 잡은 발송을 판정하고(settleClaim · 핸들러가 아직 돌면 pending 그대로 · 실패 삼킴 = running 그대로), 만료가 지난 열린 허가를 닫은 뒤 읽는다.
 * companyId = 묻는 쪽 회사(다른 회사 허가 = null).
 */
export async function grantState(companyId: string, grantId: string): Promise<GrantState | null> {
  const pre = (await query(
    `SELECT id, send_state, send_claim_id, closed_at, expires_at <= clock_timestamp() AS over,
            ${teamBridgeOnSql('$2')} AS team_on
       FROM team_proxy_grants WHERE id::text = $1 AND company_id::text = $2`,
    [grantId, companyId],
  )).rows[0];
  if (!pre) return null;
  const teamOn = pre.team_on === true;
  if (!teamOn && !pre.closed_at) await closeIfTeamOff(companyId);
  // 잡은 발송은 조회마다 판정(핸들러가 아직 돌면 캠페인 단계로 · 캠페인이 없으면 pending 그대로 = proxySendOutcome)
  if (pre.send_state === 'running' && pre.send_claim_id) {
    await settleClaim(companyId, String(pre.send_claim_id)).catch((err) => console.error('[team-proxy] 상태 조회 판정 실패:', err?.message));
  }
  if (!pre.closed_at && pre.over) {
    await withGrantLock(companyId, async (run) => {
      const again = (await run(
        `SELECT 1 FROM team_proxy_grants WHERE id = $1 AND closed_at IS NULL AND expires_at <= clock_timestamp()`,
        [pre.id],
      )).rows[0];
      if (again) await closeInLock(run, String(pre.id), 'expired');
    });
  }
  const g = (await query(
    `SELECT id, company_id, team_staff_name, team_version_id, channel, confirmed, opened_at, expires_at, extended, entry_used_at,
            send_state, closed_at, closed_reason, statement_timestamp() AS as_of
       FROM team_proxy_grants WHERE id = $1`,
    [pre.id],
  )).rows[0];
  const items = (await query(
    `SELECT ref_type, ref FROM team_proxy_items WHERE grant_id = $1 AND kind = 'send' ORDER BY created_at`,
    [pre.id],
  )).rows;
  const iso = (v: any) => (v ? new Date(v).toISOString() : null);
  return {
    id: String(g.id), companyId: String(g.company_id), staffName: String(g.team_staff_name), versionId: String(g.team_version_id),
    channel: String(g.channel), confirmed: g.confirmed as ProxyConfirmed, openedAt: iso(g.opened_at)!, expiresAt: iso(g.expires_at)!,
    extended: !!g.extended, entered: !!g.entry_used_at, sendState: g.send_state, closedAt: iso(g.closed_at), closedReason: g.closed_reason ?? null,
    sends: items.map((r: any) => ({ refType: String(r.ref_type), ref: String(r.ref) })),
    asOf: iso(g.as_of)!,
    teamOn,
  };
}

/** 닫기 — Team 「끝내기」(다리) · 한줄로AI 띠 「끝내기」 · 이미 닫힘 = 그대로(멱등) */
export async function closeGrant(companyId: string, grantId: string, reason: 'closed' | 'revoked' = 'closed'): Promise<boolean> {
  return withGrantLock(companyId, async (run) => {
    const own = (await run(`SELECT 1 FROM team_proxy_grants WHERE id::text = $1 AND company_id::text = $2`, [grantId, companyId])).rows[0];
    if (!own) throw new ProxyRefusal(404, 'NOT_FOUND', '대신 작업을 찾지 못했어요.');
    return (await closeInLock(run, grantId, reason)) > 0;
  });
}

/** 연장 — 한 번만 · 2시간 · 그날 24:00 KST 넘지 않음 · 세션 끝도 같이 */
export async function extendGrant(companyId: string, grantId: string): Promise<{ expiresAt: string }> {
  const out = await withGrantLock(companyId, async (run) => {
    if (await closeIfOffInLock(run, companyId)) return null;
    const r = await run(
      `UPDATE team_proxy_grants SET expires_at = least(expires_at + interval '${GRANT_HOURS} hours', ${KST_MIDNIGHT_SQL}), extended = true
        WHERE id::text = $1 AND company_id::text = $2 AND closed_at IS NULL AND extended = false AND expires_at > clock_timestamp()
        RETURNING expires_at, session_id`,
      [grantId, companyId],
    );
    const row = r.rows[0];
    if (!row) throw new ProxyRefusal(409, 'PROXY_ENDED', PROXY_ENDED_MESSAGE);
    if (row.session_id) await setSessionEndAt({ query: run }, String(row.session_id), new Date(row.expires_at));
    return { expiresAt: new Date(row.expires_at).toISOString() };
  });
  if (!out) throw TEAM_OFF();
  return out;
}

/**
 * 넘긴 것 한 줄(소재 · 명단) — 허가가 열려 있고 살아 있을 때만.
 * sourceKey = Team 이 정한 멱등 키(명단 = Team 대신 작업 id:명단 id · 2R) — 그 허가에 같은 키가 이미 있으면 새 줄 없이 그 줄(created false ·
 * 답을 잃은 Team 의 다시 보내기 = 같은 줄 · 허가가 그 뒤 닫혔어도).
 */
export async function addItem(
  companyId: string, grantId: string, kind: 'asset' | 'dbfile', ref: string, sourceKey: string | null = null,
): Promise<{ itemId: string; created: boolean }> {
  const out = await withGrantLock(companyId, async (run) => {
    if (await closeIfOffInLock(run, companyId)) return null;
    if (sourceKey) {
      const had = (await run(
        `SELECT i.id FROM team_proxy_items i JOIN team_proxy_grants g ON g.id = i.grant_id
          WHERE i.grant_id::text = $1 AND g.company_id::text = $2 AND i.source_key = $3`,
        [grantId, companyId, sourceKey],
      )).rows[0];
      if (had) return { itemId: String(had.id), created: false };
    }
    const ok = (await run(
      `SELECT 1 FROM team_proxy_grants WHERE id::text = $1 AND company_id::text = $2 AND closed_at IS NULL AND expires_at > clock_timestamp()`,
      [grantId, companyId],
    )).rows[0];
    if (!ok) throw new ProxyRefusal(409, 'PROXY_ENDED', PROXY_ENDED_MESSAGE);
    const r = await run(
      `INSERT INTO team_proxy_items (grant_id, kind, ref, source_key) VALUES ($1, $2, $3, $4) RETURNING id`,
      [grantId, kind, ref, sourceKey],
    );
    return { itemId: String(r.rows[0].id), created: true };
  });
  if (!out) throw TEAM_OFF();
  return out;
}

/** 넘긴 것 목록(읽기만) · sourceKey = Team 멱등 키(없으면 null) */
export async function itemsOf(grantId: string, kind: 'asset' | 'dbfile' | 'send'): Promise<Array<{ id: string; ref: string; sourceKey: string | null; createdAt: string }>> {
  const r = await query(`SELECT id, ref, source_key, created_at FROM team_proxy_items WHERE grant_id::text = $1 AND kind = $2 ORDER BY created_at`, [grantId, kind]);
  return r.rows.map((x: any) => ({ id: String(x.id), ref: String(x.ref), sourceKey: x.source_key ?? null, createdAt: new Date(x.created_at).toISOString() }));
}

/**
 * Team 스위치 켜기 · 끄기(슈퍼관리자 문의 유일한 길 · 2R #3) — 대리 허가와 같은 회사 잠금 안에서 스위치를 바꾸고(team-bridge.setTeamBridge),
 * 끄면 같은 트랜잭션에서 그 회사 열린 허가를 모두 닫는다(closeIfOffInLock · 세션 끝 · 다시 켜도 옛 허가 · 세션은 살아나지 않음).
 * 잠금이 같아 열기 · 발송 잡기가 켜짐을 본 뒤 끄기가 끼어들 수 없다(끄기는 그 열기의 커밋을 기다린 뒤 그 허가까지 닫는다).
 */
export async function switchTeamBridge(companyIdRaw: string, enabled: boolean, actorId: string | null): Promise<boolean | null> {
  // 잠금 키 = 회사 id 글자(열기 · 발송 잡기는 DB 에서 읽은 소문자) — 주소에 대문자로 와도 같은 잠금을 잡는다(3R)
  const companyId = companyIdRaw.toLowerCase();
  return withGrantLock(companyId, async (run) => {
    const on = await setTeamBridge(companyId, enabled, actorId, run);
    if (on === false) await closeIfOffInLock(run, companyId);
    return on;
  });
}
