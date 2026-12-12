/**
 * ★ 2026-12-06 CT: Team 한줄로 다리 실행 종류 열둘의 엔진(설계서 team-hanjullo docs/design.md §26-2 ③ · §26-3 A · C · D · J).
 *
 * runAttempt(utils/team-produce.ts)의 engine 이음매로만 불린다 = 같은 토큰 한 번 · 같은 계정 · 차감 합 = 그 시도.
 * 처리 = 화면 라우트 처리 함수를 그 회사 계정으로 그대로(이름 붙여 내보낸 함수 · 몸 0줄 변화) · 그 함수가 읽는 칸(params · 받은 파일)을 화면 요청과 같은 값으로 채운다.
 * 거절 = 처리 함수가 쓴 코드 · 문장 · 상태 그대로(failOf · 허용 덧칸 = FAIL_EXTRAS).
 *
 * 칸 표(문마다 · 처리 함수가 읽는 칸):
 *   agency_submit   = 다리 multipart 요청 그대로(받은 파일 · 확인 칸 = multer 가 읽음) · 줄 = 자격 → 받기 → 접수(화면과 같은 차례)
 *   agency_cancel   = params.id · body.reason · body.revision
 *   journey_design  = body { interviewId, plan, answers, callbackNumber }
 *   journey_step    = params.id · params.stepId · body = 단계 고침 칸
 *   journey_activate= params.id · body { acknowledgedOverlaps, confirmCallbackExclusion, expectedFingerprint(필수) }
 *   journey_pause   = params.id
 *   auto_preview · auto_update · auto_start · auto_approve = heldPreviewTurn 안에서 그 처리 함수(D-3 보관)
 *   kakao_match     = body { campaignObjective, purposeKey }
 *   kakao_template  = 등록(회사 관리자 관문 + POST /templates 처리 함수) → 검수 요청(params.templateCode)
 */
import { ACT_KINDS, callHandler, failOf, produceDoor, type ActKind, type AttemptKind, type EngineOut } from './team-produce';
import { dmHandlers, dmWinnersChain } from '../routes/dm';
import { emailHandlers } from '../routes/email';
import { requestAs, runChain, type BridgeUser, type CapturedReply } from './reply-capture';
import { requireCompanyAdmin } from '../middlewares/auth';
import { agencyHandlers } from '../routes/agency-send';
import { aiHandlers } from '../routes/ai';
import { alimtalkHandlers } from '../routes/alimtalk';
import { heldPreviewTurn, PreviewBusyError } from './automarketing-preview';
import { isMissingSchemaError } from './db-errors';
import { isNewKakaoCode } from './campaign-purpose';
import { snsHandlers } from '../routes/sns';
import { publishSnsVersion } from './team-sns';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAD: EngineOut = { ok: false, code: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.', status: 400 };

export const isActKind = (k: unknown): k is ActKind => typeof k === 'string' && (ACT_KINDS as readonly string[]).includes(k);

const strip = (b: any): Record<string, unknown> => { const { success: _s, ...rest } = b ?? {}; return rest; };

/** 처리 함수 답 → 엔진 답(2xx 이고 success 가 false 가 아닌 것만 성공) */
function outOf(r: CapturedReply, kind: ActKind, pick: (b: any) => Record<string, unknown> = strip): EngineOut {
  if (r.status < 400 && r.body !== undefined && r.body?.success !== false) return { ok: true, result: pick(r.body) };
  return failOf(r, kind);
}

/**
 * 대행 요청 한 건 = 거울 줄 · 방 첫 사건에 쓰는 칸만(담당자 번호 · 회신번호 = 목록 읽기 문이 화면 꼴로)
 * ★1212 제목 · 발송 시각 · 받는 분 수 = Team 첫 사건 「대행발송 「제목」 · 검사 대기 · 시각 · 받는 분」(목록 읽기 문 agencyPublicRow 와 같은 칸 이름 · 같은 값)
 */
export const pickRun = (x: any) => ({
  id: x?.id ?? null, status: x?.status ?? null, revision: x?.revision ?? null, contentVersion: x?.contentVersion ?? null,
  subject: x?.subject ?? null, requestedAt: x?.requestedAt ?? null, recipientCount: x?.recipientCount ?? null,
});

async function held(user: BridgeUser, kind: ActKind, previewId: string | null, run: () => Promise<CapturedReply>): Promise<EngineOut> {
  try {
    return outOf(await heldPreviewTurn(previewId, user.companyId, user.userId, run), kind);
  } catch (err: any) {
    if (err instanceof PreviewBusyError) return { ok: false, code: 'PREVIEW_BUSY', message: err.message, status: 409 };
    if (isMissingSchemaError(err)) return { ok: false, code: 'DB_MIGRATION_PENDING', message: 'DB 마이그레이션 필요: team_auto_previews 생성 요청', status: 503 };
    throw err;
  }
}

const idOf = (v: unknown): string | null => (typeof v === 'string' && UUID_RE.test(v) ? v.toLowerCase() : null);

export async function actEngine(kind: AttemptKind, user: BridgeUser, _token: string, input: unknown): Promise<EngineOut> {
  if (!isActKind(kind)) return { ok: false, code: 'BAD_KIND', message: '이 문에서 받지 않는 종류예요.', status: 400 };
  const inp: any = input ?? {};
  switch (kind) {
    case 'agency_submit': {
      const req = inp.req;
      if (!req) return BAD;
      req.user = user;
      return outOf(await runChain([agencyHandlers.eligible, agencyHandlers.upload, agencyHandlers.oneStep] as any, req), kind,
        (b) => ({ requests: (Array.isArray(b.requests) ? b.requests : []).map(pickRun), notice: b.notice ?? null }));
    }
    case 'agency_cancel': {
      const id = idOf(inp.requestId);
      if (!id) return BAD;
      const r = await callHandler(agencyHandlers.cancel as any, user, { reason: inp.reason, revision: inp.revision }, { params: { id } });
      return outOf(r, kind, (b) => ({ pending: b.pending === true, request: pickRun(b.request) }));
    }
    case 'journey_design':
      return outOf(await callHandler(aiHandlers.journeyDesign, user, { interviewId: inp.interviewId, plan: inp.plan, answers: inp.answers, callbackNumber: inp.callbackNumber }), kind);
    case 'journey_step': {
      const id = idOf(inp.journeyId);
      const stepId = idOf(inp.stepId);
      if (!id || !stepId || !inp.patch || typeof inp.patch !== 'object') return BAD;
      return outOf(await callHandler(aiHandlers.journeyStep, user, inp.patch, { params: { id, stepId } }), kind);
    }
    case 'journey_activate': {
      const id = idOf(inp.journeyId);
      if (!id || typeof inp.expectedFingerprint !== 'string' || !inp.expectedFingerprint) return BAD;
      const r = await callHandler(aiHandlers.journeyActivate, user, {
        acknowledgedOverlaps: Array.isArray(inp.acknowledgedOverlaps) ? inp.acknowledgedOverlaps : [],
        confirmCallbackExclusion: inp.confirmCallbackExclusion === true,
        expectedFingerprint: inp.expectedFingerprint,
      }, { params: { id } });
      // 회신번호 확인 필요 = 처리 함수가 200 + success false 로 답한다(화면 확인 창) → 그 문장 · 수를 거절로
      if (r.body?.callbackConfirmRequired && !r.body.code) r.body.code = 'CALLBACK_CONFIRM_REQUIRED';
      return outOf(r, kind);
    }
    case 'journey_pause': {
      const id = idOf(inp.journeyId);
      if (!id) return BAD;
      return outOf(await callHandler(aiHandlers.journeyPause, user, {}, { params: { id } }), kind);
    }
    case 'auto_preview':
      return held(user, kind, null, () => callHandler(aiHandlers.autoPreview, user, inp.body ?? {}));
    case 'auto_update': {
      const pid = idOf(inp.body?.preview_id);
      if (!pid) return BAD;
      return held(user, kind, pid, () => callHandler(aiHandlers.autoPreviewUpdate, user, inp.body));
    }
    case 'auto_start': {
      const pid = idOf(inp.previewId);
      if (!pid) return BAD;
      return held(user, kind, pid, () => callHandler(aiHandlers.autoFromPreview, user, { preview_id: pid, revision: inp.revision, variant_index: inp.variantIndex }));
    }
    case 'auto_approve': {
      const pid = idOf(inp.body?.preview_id);
      const operatorId = idOf(inp.operatorId);
      if (!pid || !operatorId) return BAD;
      return held(user, kind, pid, () => callHandler(aiHandlers.autoApproveWindow, user, inp.body, { params: { id: operatorId } }));
    }
    // ★ §26-4 0-2 다솜 — 요금제 문 = 지금 DM 문 그대로(produceDoor 'dm') · 처리 = DM 라우트 처리 함수 그대로
    case 'dm_template': {
      const door = await produceDoor(user, 'dm');
      if (door) return { ok: false, code: door.code, message: door.message, status: 403 };
      const r = await callHandler(dmHandlers.templateBuild, user, { key: inp.key, input: inp.input, age: inp.age, expected_cost: inp.expectedCost, attempt_token: _token });
      return outOf(r, kind, (b) => ({ dm: b.dm ?? null, charged: b.charged ?? null, posterFallback: b.poster_fallback === true, copyFlags: Array.isArray(b.copy_flags) ? b.copy_flags : [], presetSectionId: b.preset_section_id ?? null }));
    }
    // ★ §26-5 0-1 서윤 — 처리 = 메일 라우트 처리 함수 그대로(요금제 문 = 처리 함수 안 ensureEmailAccess ⑩)
    case 'email_template': {
      const r = await callHandler(emailHandlers.templateBuild, user, { key: inp.key, input: inp.input, age: inp.age, expected_cost: inp.expectedCost, attempt_token: _token });
      return outOf(r, kind, (b) => ({ campaign: b.campaign ?? null, charged: b.charged ?? null, copyFlags: Array.isArray(b.copy_flags) ? b.copy_flags : [], subjects: Array.isArray(b.subjects) ? b.subjects : [], preheader: typeof b.preheader === 'string' ? b.preheader : '' }));
    }
    case 'dm_frame': {
      // ★ §26-5 머리 · 꼬리 = DM · 메일 같은 회사 정보 · 메일 일(channel email) = 메일 문
      const door = await produceDoor(user, inp.channel === 'email' ? 'email' : 'dm');
      if (door) return { ok: false, code: door.code, message: door.message, status: 403 };
      if (!inp.patch || typeof inp.patch !== 'object') return BAD;
      return outOf(await callHandler(dmHandlers.brandFramePut, user, inp.patch), kind);
    }
    case 'dm_winners': {
      const req = inp.req;
      const id = idOf(inp.dmId);
      if (!req || !id) return BAD;
      const door = await produceDoor(user, 'dm');
      if (door) return { ok: false, code: door.code, message: door.message, status: 403 };
      req.user = user;
      req.params = { ...(req.params || {}), id };
      return outOf(await runChain(dmWinnersChain as any, req), kind);
    }
    // ★ §26-6 0-1 하람 — SNS 다리 문 전부 처리 함수 앞 produceDoor 'sns'(요금제 + 회사 개방 ENV ⑩) · 처리 = SNS 라우트 처리 함수 그대로
    case 'sns_publish':
      return publishSnsVersion(user, inp);
    case 'sns_voice': {
      const door = await produceDoor(user, 'sns');
      if (door) return { ok: false, code: door.code, message: door.message, status: door.status };
      return outOf(await callHandler(snsHandlers.voice, user, { voices: inp.voices }), kind);
    }
    case 'sns_tagset': {
      const door = await produceDoor(user, 'sns');
      if (door) return { ok: false, code: door.code, message: door.message, status: door.status };
      if (!Array.isArray(inp.add) || !inp.add.length) return BAD;
      return outOf(await callHandler(snsHandlers.tagSet, user, { add: inp.add }), kind);   // 더하기만(빼기 = 한줄로AI 화면)
    }
    case 'kakao_match':
      return outOf(await callHandler(aiHandlers.alimtalkMatch, user, { campaignObjective: inp.campaignObjective, purposeKey: inp.purposeKey }), kind);
    case 'kakao_template': {
      const t = inp.template;
      if (!t || typeof t !== 'object' || !isNewKakaoCode(t.categoryCode)) {
        return { ok: false, code: 'BAD_CATEGORY', message: '템플릿 카테고리를 목적 목록의 새 코드로 골라 주세요.', status: 400 };
      }
      const reg = await runChain([requireCompanyAdmin as any, alimtalkHandlers.createTemplate], requestAs(user, t));
      if (reg.status >= 400 || reg.body?.success === false) return failOf(reg, kind);
      const tpl = reg.body?.template ?? {};
      const code = String(tpl.template_code ?? '');
      // 검수 요청 실패 = 등록은 남는다(같은 토큰으로 다시 등록하지 않음) · 그 문장을 결과에 싣고 검수는 한줄로AI 화면에서 다시
      const ins = code ? await callHandler(alimtalkHandlers.inspect, user, {}, { params: { templateCode: code } }) : null;
      const inspected = !!ins && ins.status < 400 && ins.body?.success !== false;
      return {
        ok: true,
        result: {
          templateId: tpl.id ?? null, templateCode: code || null, status: tpl.status ?? null, inspected,
          inspectMessage: inspected ? null : String(ins?.body?.error || ins?.body?.message || '검수 요청을 보내지 못했어요. 한줄로AI 알림톡 화면에서 검수를 요청해 주세요.'),
        },
      };
    }
  }
}
