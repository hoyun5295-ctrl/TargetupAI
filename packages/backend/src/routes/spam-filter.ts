import { createHash } from 'crypto';
import { demoBlock } from '../utils/demo-company';   // ★ 2026-10-09 시연 회사 = 사람이 누르는 발송·돈 입구 거절(설계서 docs/2026-10-09-demo-company-design.md §3)
import { Request, Response, Router } from 'express';
import pool, { mysqlQuery, query } from '../config/database';
import { TIMEOUTS } from '../config/defaults';
import { authenticate } from '../middlewares/auth';
import { replaceVariables, prepareFieldMappings, getOpt080Number, buildAdSubject } from '../utils/messageUtils';
import { eucKrByteLength, smsRowOverLimit, smsTooLongText } from '../utils/message-byte';   // ★ 2026-11-18 C143 E3 — SMS 90바이트 판정 한 줄
import { SUCCESS_CODES, PENDING_CODES, SPAM_RESULT, spamFailDetail, deliveredUnreportedResult } from '../utils/sms-result-map';
import { prepaidDeduct, prepaidRefund, REFUND_KEYS } from '../utils/prepaid';
import { sendSystemAlert } from '../utils/system-alert';
import { getTestSmsTables, toQtmsgType, insertTestSmsQueue } from '../utils/sms-queue';
import { normalizeContent, computeMessageHash, cleanupStaleActiveTests, fetchSpamQtmsgRows, refundSpamSendFailures, resolveSpamReportTest, parseReportAgeMs, spamReportReceivedAt, spamBlockedDue, decideSpamResult, spamStampReady } from '../utils/spam-test-queue';
import { matchProbeReport, spamProbeSchemaReady, spamTestFinalBy } from '../utils/spam-probe';
// ★ 2026-09-26 한줄로 V2 m040 — 검사 발신번호 = 등록 번호만(발송 경로와 같은 CT)
import { isManualSpamCallbackAllowed, manualSpamInProgressInTx, MANUAL_SPAM_IN_PROGRESS_SQL, spamTestRunElapsedMs } from '../utils/spam-test-queue';   // ★ C103 F1 수동 검사 수락 규칙 CT
import { getSampleCustomerScope } from '../utils/store-scope';
import { recoverAgencySpamErrors } from '../utils/agency-send-worker';   // ★ 2026-11-11 C125 늦은 보고 → 대행발송 대기 해제
import { resolveOwnerScope } from '../utils/owner-scope';
import { buildSpamBlockHints, spamHintsResponse, spamHintLine, isDiagColumnMissing, diagReasonText, textHasUrl, ownManualSpamTestId, startScreenRewrite, nextScreenRewrite, applyScreenFix, SPAM_FIX_TEXT } from '../utils/spam-diag';
import { migrationPendingBody } from '../utils/db-errors';   // ★ 2026-11-24 막힌 부분 짚어 보기(D1 ~ D4)
// ★2026-09-25 미가입 회사 무료 체험 3회(차감 0 · 청구 집계 제외) · 검사 판정 한 벌
import {
  SPAM_TRIAL_LIMIT, SPAM_TRIAL_LOCK_SQL, SPAM_TRIAL_SOURCE, countSpamTrialsInTx, judgeSpamVerdict, readSpamTrialStatus, withExpectedSpamDevices,
  notAutoSpamSourceSql, spamCustomerTestSql,
} from '../utils/spam-trial';

import { spamAppTokenVerdict } from '../utils/spam-app-auth';
import { SPAM_FILTER_OPEN_SQL } from '../utils/plan-guard';
// ★ 2026-09-28 검사 입구 글자 검사 — 발송 버튼과 같은 판정(게이트웨이 CP949 표)
import { unsupportedSmsCharCodes } from '../utils/sms-charset';
import { smsTextPlaces } from '../utils/message-sanitizer';   // ★ 2026-11-06 C109 반려 위치 문장
import { parseQueryInt, QUERY_PAGE_MAX } from '../utils/normalize';   // ★ C105 H4(R59) 주소 · SQL 숫자 값 CT

const router = Router();
/** ★ 2026-12-06 Team 다리(team-hanjullo §26-3 E-0) — /tests 처리 함수에 이름만 붙여 내보냄(몸 0줄 변화) */
export const spamFilterHandlers = {} as Record<'tests', (req: any, res: any) => Promise<unknown>>;

// 테스트 타임아웃 (3분) — config/defaults.ts 중앙관리
const TEST_TIMEOUT_MS = TIMEOUTS.spamFilterTest;

// ★ 2026-09-26 한줄로 V2 m038 — 사용자별 검사 등록 직렬화(트랜잭션 잠금 · 커밋/롤백에 풀린다)
// ★ 2026-11-05 C103 F1 — 사용자 잠금 · 진행 중 1건 · 배정 발신번호 = spam-test-queue 수동 검사 수락 규칙 CT(여정 칸 검사와 같은 규칙)

// 앱 인증 토큰 — ★ 2026-09-26 한줄로 V2 S1-H09 판정 CT(spam-app-auth)로. 옛: 설정이 비면 소스의 기본 토큰이 열쇠였다.
let spamAppTokenUnconfiguredWarned = false;
/** 앱 요청 인증 — 통과면 null, 아니면 이미 보낸 응답(호출부는 return) */
function rejectSpamAppRequest(req: Request, res: Response): Response | null {
  const verdict = spamAppTokenVerdict(req.headers['x-spam-token']);
  if (verdict === 'ok') return null;
  if (verdict === 'unconfigured') {
    if (!spamAppTokenUnconfiguredWarned) {
      spamAppTokenUnconfiguredWarned = true;
      console.error('[SpamFilter] SPAM_APP_TOKEN 미설정 — 검사 단말 앱 요청을 받지 않는다(스팸 검사 결과가 들어오지 않음)');
    }
    return res.status(503).json({ error: '서버 인증 설정이 필요합니다.', code: 'SPAM_APP_TOKEN_UNCONFIGURED' });
  }
  return res.status(401).json({ error: '인증 실패' });
}

// ★ D79: 인라인 normalizeContent/computeMessageHash 제거 → CT-09 spam-test-queue.ts에서 import

// ============================================================
// [POST] /api/spam-filter/test — 스팸필터 테스트 요청
// ============================================================
router.post('/test', authenticate, demoBlock, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const companyId = (req as any).user.companyId;
    const { callbackNumber, messageContentSms, messageContentLms, messageType, subject, firstRecipient: clientFirstRecipient } = req.body;

    if (!callbackNumber) {
      return res.status(400).json({ error: '발신번호를 입력해주세요.' });
    }
    if (!messageContentSms && !messageContentLms) {
      return res.status(400).json({ error: '테스트할 메시지를 입력해주세요.' });
    }
    // ★ 2026-09-26 한줄로 V2 m040 — 등록되지 않은 발신번호는 통신사가 막아(발신번호 사전등록제) 유료 검사가 헛돈다.
    //   발송 경로와 같은 CT로 거른다(사용자 배정 범위 포함).
    if (!(await isManualSpamCallbackAllowed(companyId, userId, String(callbackNumber || '')))) {   // ★ 1019 B-1005-5② 집합과 같은 표기(숫자만) · ★ C103 F1 CT
      return res.status(400).json({ error: '등록된 발신번호로만 스팸 검사를 할 수 있습니다. 발신번호 관리에서 확인해 주세요.', code: 'UNREGISTERED_CALLBACK' });
    }

    // ★ D53: 요금제 게이팅 — spam_filter_enabled 체크 (스타터+ 이용 가능) · ★1026 대행 스위치 회사도 열린다(판정 조각 = plan-guard)
    const planCheck = await query(
      `SELECT ${SPAM_FILTER_OPEN_SQL} AS spam_filter_enabled FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       WHERE c.id = $1`,
      [companyId]
    );
    // ★2026-09-25 요금제에 스팸 검사가 없는 회사 = 무료 체험(회사당 평생 3회 · 차감 0 · 청구 집계 제외).
    //   여기서는 빠른 거절만 한다. 한 칸을 실제로 쓰는 판정은 테스트 행을 넣는 트랜잭션 안(잠금 뒤 재확인)이다.
    const trialMode = !planCheck.rows[0]?.spam_filter_enabled;
    if (trialMode) {
      const trial = await readSpamTrialStatus(companyId);
      if (trial.remaining <= 0) {
        return res.status(403).json({
          error: `무료 스팸 검사 ${SPAM_TRIAL_LIMIT}번을 모두 쓰셨어요. 요금제에 가입하면 계속 쓸 수 있어요.`,
          code: 'SPAM_TRIAL_EXHAUSTED',
          trial,
        });
      }
    }

    // 1) stale 테스트 자동 정리 (타임아웃 초과 active → completed/timeout 처리)
    // ★ 2026-09-26 한줄로 V2 F46 — 큐 워커와 같은 CT(실행 시작 시각 기준). 옛 등록 시각 기준 전역 정리는 오래 기다렸다
    //   막 시작한 큐 검사를 timeout으로 닫았다.
    await cleanupStaleActiveTests(TEST_TIMEOUT_MS);

    // 2) 사용자별 active/pending 테스트 1건 제한
    // ★ 1018 AI 한줄로 자동 검사는 수동 검사를 막지 않는다 · ★ C103 F1 줄에 선(queued) 여정 칸 수동 검사도 진행 중으로 센다(CT 문장 하나)
    const activeCheck = await query(MANUAL_SPAM_IN_PROGRESS_SQL, [userId]);
    if (activeCheck.rows.length > 0) {
      return res.status(409).json({
        error: '이미 진행 중인 테스트가 있습니다.',
        testId: activeCheck.rows[0].id
      });
    }

    // 2) 실제 발송될 메시지 내용 결정 + 해시 계산
    const isLmsType = messageType === 'LMS' || messageType === 'MMS';
    const rawActualContent = isLmsType ? (messageContentLms || '') : (messageContentSms || '');

    // ★ D102: prepareFieldMappings 컨트롤타워로 통합 (customer_schema 조회 + extractVarCatalog + enrichWithCustomFields)
    const spamFieldMappings = await prepareFieldMappings(companyId);

    let firstCustomer: Record<string, any>;
    if (clientFirstRecipient && typeof clientFirstRecipient === 'object' && Object.keys(clientFirstRecipient).length > 0) {
      firstCustomer = clientFirstRecipient;
    } else {
      // ★ storageType 기반 동적 필터 — 직접 컬럼만 SELECT, JSONB 내부 키는 custom_fields 컬럼에서 접근 (D72)
      const spamMappingCols = Object.values(spamFieldMappings).filter((m: any) => m.storageType !== 'custom_fields').map((m: any) => m.column);
      const spamSelectCols = [...new Set(['phone', 'custom_fields', ...spamMappingCols])].join(', ');
      // ★ 2026-09-22 브랜드 격리: 분류코드 사용자는 자기 코드 고객에서만 샘플을 고른다(CT-02 getStoreScope 경유 · 빈 조각이면 종전 SQL 그대로)
      const sampleScope = await getSampleCustomerScope(companyId, userId, { userType: (req as any).user.userType, paramIndex: 2 });
      const firstCustomerResult = await query(
        `SELECT ${spamSelectCols} FROM customers WHERE company_id = $1 AND is_active = true AND sms_opt_in = true${sampleScope.where} ORDER BY created_at DESC LIMIT 1`,
        [companyId, ...sampleScope.params]
      );
      firstCustomer = firstCustomerResult.rows[0] || {};
    }

    // 해시는 치환 후 내용으로 계산 (앱이 리포트하는 내용과 일치시킴)
    // ★ D92: %회신번호% 치환 — 수동 스팸테스트에서도 callbackNumber 전달
    const spamAddressBookFields = callbackNumber ? { callback: callbackNumber, extra1: '', extra2: '', extra3: '', name: '' } : undefined;
    const personalizedForHash = replaceVariables(rawActualContent, firstCustomer, spamFieldMappings, spamAddressBookFields);
    const messageHash = computeMessageHash(personalizedForHash);

    // 3) 동일 발신번호 + 동일 메시지 해시로 진행 중인 테스트 차단 (세션 격리)
    if (messageHash) {
      const callbackClean = callbackNumber.replace(/-/g, '');
      const duplicateCheck = await query(
        `SELECT id FROM spam_filter_tests
         WHERE status = 'active'
           AND REPLACE(callback_number, '-', '') = $1
           AND message_hash = $2`,
        [callbackClean, messageHash]
      );
      if (duplicateCheck.rows.length > 0) {
        return res.status(409).json({
          error: '동일한 발신번호와 메시지로 진행 중인 테스트가 있습니다.',
          message: '해당 테스트가 완료된 후 다시 시도해주세요.'
        });
      }
    }

    // 4) 활성 테스트폰 조회
    const devices = await query(
      `SELECT id, carrier, phone FROM spam_filter_devices
       WHERE is_active = true ORDER BY carrier`
    );
    if (devices.rows.length === 0) {
      return res.status(400).json({ error: '지금은 스팸 검사를 할 수 없습니다. 관리자에게 문의하세요.' });
    }

    // 5) 발송 건수 계산 + 메시지 타입 결정
    const messageTypes: string[] = [];
    if (isLmsType) {
      if (messageContentLms) messageTypes.push('LMS');
    } else {
      if (messageContentSms) messageTypes.push('SMS');
    }
    const spamSendCount = devices.rows.length * messageTypes.length;
    const spamDeductType = messageTypes[0] || 'SMS';

    // ★ 2026-09-28 실제로 나갈 본문·제목을 여기서 한 번 만든다(샘플 고객 치환 · (광고) 제목). 아래 적재 반복은 이 값을 그대로 보낸다.
    //   문자로 보낼 수 없는 글자(보이지 않는 글자 포함)가 있으면 검사 행·체험 횟수·차감 전에 멈춘다.
    //   옛: 검사 없이 적재 → 게이트웨이가 9401로 반려 → 3사 모두 '전달 실패' · 체험 횟수는 빠졌다(0928 실측 U+200B 15곳 4건).
    const outgoing = messageTypes.map((msgType) => {
      // ★ #3+D92: 개인화 변수를 샘플 데이터로 치환하여 발송 (원본은 DB에 보관) · %회신번호%도 callbackNumber로 치환
      const rawContent = msgType === 'SMS' ? messageContentSms : messageContentLms;
      const content = replaceVariables(rawContent || '', firstCustomer, spamFieldMappings, spamAddressBookFields);
      // ★ KISA 2026-05: 본문에 (광고) 포함 여부로 광고 판단 → 제목에도 (광고) 부착
      const isAdDetected = /^\s*[(（]\s*광고\s*[)）]/.test(content || ''); // 반각·전각 (광고) 모두 감지
      const titleStr = (msgType === 'LMS' || msgType === 'MMS') ? buildAdSubject(subject || '', msgType, isAdDetected) : '';
      return { msgType, content, titleStr };
    });
    const unsupportedChars = unsupportedSmsCharCodes(...outgoing.flatMap((o) => [o.content, o.titleStr]));
    if (unsupportedChars.length > 0) {
      // ★ 2026-11-06 C109 D7 — 반려 문장에 위치(P4 · 그 글자는 넣지 않는다 · 옛: 목록을 세고도 문장에 0)
      const places = [...new Set(outgoing.flatMap((o) => [smsTextPlaces([{ label: '본문', text: o.content }]), smsTextPlaces([{ label: '제목', text: o.titleStr }])]).filter((x): x is string => !!x))].join(', ');
      const error = `문자로 보낼 수 없는 글자가 있어 검사하지 않았어요${places ? `: ${places}` : ''}. 작성 화면 안내에서 바꾸거나 지운 뒤 다시 검사해 주세요(안내가 없으면 받는 사람 정보의 글자를 확인해 주세요). 검사 횟수와 요금은 그대로예요.`;
      return res.status(400).json({
        error,
        code: 'SMS_UNSUPPORTED_CHARS',
        chars: unsupportedChars,
      });
    }
    // ★ 2026-11-18 C143 E3(뿌리 R68 길이 축 · Codex 설계 1R #4) — SMS 로 나갈 검사 글이 90바이트를 넘으면 검사 행 · 체험 횟수 · 차감 앞에서 멈춘다(글자 반려와 같은 자리 · 같은 꼴).
    //   옛: 적재 CT 가 막으면 검사 행이 남아 결과가 시간 초과로 보였다(통신사 실패와도 다른 안내).
    const tooLongSms = outgoing.find((o) => o.msgType === 'SMS' && smsRowOverLimit('S', o.content));
    if (tooLongSms) {
      return res.status(400).json({ error: smsTooLongText(eucKrByteLength(tooLongSms.content)), code: 'SMS_TOO_LONG' });
    }

    // ★ D103: getOpt080Number 컨트롤타워 사용 (인라인 조회 제거)
    const spamCheckNumber = await getOpt080Number(userId || null, companyId) || null;

    // 7) 테스트 건 생성 (message_hash 포함) — 차감 전에 생성하여 testId를 referenceId로 사용
    let testId: string;
    if (trialMode) {
      // ★2026-09-25 체험: 회사 잠금 → 센다 → 남았을 때만 넣는다(한 트랜잭션). 동시 요청이 3을 넘기지 못한다.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(SPAM_TRIAL_LOCK_SQL, [companyId]);
        // ★ 2026-09-26 한줄로 V2 m038 — 사용자 잠금 뒤 진행 중 검사를 다시 본다(위 확인은 잠금 없는 빠른 거절일 뿐) · ★ C103 F1 CT
        const dupInTx = await manualSpamInProgressInTx((sql, p) => client.query(sql, p), userId);
        if (dupInTx) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: '이미 진행 중인 테스트가 있습니다.', testId: dupInTx });
        }
        const used = await countSpamTrialsInTx(client, companyId);
        if (used >= SPAM_TRIAL_LIMIT) {
          await client.query('ROLLBACK');
          return res.status(403).json({
            error: `무료 스팸 검사 ${SPAM_TRIAL_LIMIT}번을 모두 쓰셨어요. 요금제에 가입하면 계속 쓸 수 있어요.`,
            code: 'SPAM_TRIAL_EXHAUSTED',
          });
        }
        const ins = await client.query(
          `INSERT INTO spam_filter_tests
           (company_id, user_id, callback_number, message_content_sms, message_content_lms, message_hash, spam_check_number, status, source)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8)
           RETURNING id, created_at`,
          [companyId, userId, callbackNumber, messageContentSms || null, messageContentLms || null, messageHash || null, spamCheckNumber, SPAM_TRIAL_SOURCE]
        );
        await client.query('COMMIT');
        testId = ins.rows[0].id;
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw txErr;
      } finally {
        client.release();
      }
    } else {
      // ★ 2026-09-26 한줄로 V2 m038 — 연타·동시 요청이면 위 빠른 확인을 둘 다 통과해 검사 2건·차감 2번이 됐다.
      //   사용자 잠금 안에서 다시 확인하고 넣는다(체험 경로와 같은 모양).
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const dupInTx = await manualSpamInProgressInTx((sql, p) => client.query(sql, p), userId);   // ★ C103 F1 CT
        if (dupInTx) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: '이미 진행 중인 테스트가 있습니다.', testId: dupInTx });
        }
        const testResult = await client.query(
          `INSERT INTO spam_filter_tests
           (company_id, user_id, callback_number, message_content_sms, message_content_lms, message_hash, spam_check_number, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')
           RETURNING id, created_at`,
          [companyId, userId, callbackNumber, messageContentSms || null, messageContentLms || null, messageHash || null, spamCheckNumber]
        );
        await client.query('COMMIT');
        testId = testResult.rows[0].id;
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw txErr;
      } finally {
        client.release();
      }
    }

    // ★ 선불 잔액 차감 (테스트폰 × 메시지타입 = 실제 발송 건수)
    // ★ 크레딧 모델 v2 (2026-06-30): "프로 이상 스팸필터 테스트 무료" 전면 폐지 — 전 플랜 항상 과금(현금/후불).
    // ★ 2026-09-25 체험 검사는 차감하지 않는다(무료 체험 = 잔액·무료 문자 어느 쪽도 쓰지 않는다).
    let spamDeductAmount = 0;
    if (!trialMode) {
      const spamDeduct = await prepaidDeduct(companyId, spamSendCount, spamDeductType, testId, userId, 'spam');
      if (!spamDeduct.ok) {
        // 차감 실패 시 테스트 레코드 cancelled 처리
        await query(`UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW() WHERE id = $1`, [testId]);
        return res.status(402).json({
          error: spamDeduct.error,
          insufficientBalance: true,
          balance: spamDeduct.balance,
          requiredAmount: spamDeduct.amount
        });
      }
      spamDeductAmount = spamDeduct.amount || 0;
    }

    // ★ D32: 실제 타겟 최상단 고객 데이터로 치환 (하드코딩 완전 제거)
    // replaceVariables가 타입포맷+잔여변수 strip 모두 처리

    // ★2026-09-25 체험 검사가 한 통도 못 나가고 실패하면 그 체험은 쓰지 않은 것으로 되돌린다(행 삭제 = 세는 대상에서 빠진다).
    //   한 통이라도 나갔으면 되돌리지 않는다(테스트폰에 이미 문자가 갔다).
    let sentCount = 0;
    // ★ 2026-09-26 F30: 이번 회차에 만든 결과 행 — 적재가 실패하면 지운다(남으면 stale 정리로 timeout이 되어 후불에 1건 청구).
    let pendingResultId: string | null = null;
    try {
    for (const device of devices.rows) {
      for (const { msgType, content, titleStr } of outgoing) {
        // 결과 행 생성
        const inserted = await query(
          `INSERT INTO spam_filter_test_results (test_id, carrier, message_type, phone)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [testId, device.carrier, msgType, device.phone]
        );
        pendingResultId = inserted.rows[0]?.id ?? null;

        // QTmsg 테스트 라인으로 발송 — 본문·제목 = 위에서 글자 검사를 마친 값(outgoing)
        await insertTestSmsQueue(
          device.phone,
          callbackNumber,
          content,
          msgType,
          testId,
          titleStr
        );
        sentCount += 1;
        pendingResultId = null;
      }
    }
    } catch (sendErr) {
      if (trialMode && sentCount === 0) {
        await query(`DELETE FROM spam_filter_test_results WHERE test_id = $1`, [testId]).catch(() => undefined);
        await query(`DELETE FROM spam_filter_tests WHERE id = $1 AND source = $2`, [testId, SPAM_TRIAL_SOURCE]).catch(() => undefined);
        console.error(`[SpamFilter] 체험 검사 발송 실패 — 체험을 되돌림 testId=${testId}`);
      }
      // ★ 2026-09-26 한줄로 V2 F30(B-0925-4) — 유료 검사는 **나간 건수만 남기고** 선불을 되돌린다(차감 − 나간 건 = keepCount).
      //   어디서 실패했든 같은 목표라 다시 불러도 멱등이다. 후불은 prepaidRefund가 곧바로 돌아온다(결과 행 기준 청구).
      if (!trialMode) {
        if (pendingResultId) {
          await query(`DELETE FROM spam_filter_test_results WHERE id = $1`, [pendingResultId]).catch(() => undefined);
        }
        const refundRes = await prepaidRefund(companyId, 0, spamDeductType, testId, '스팸 검사 발송 실패 환불', 'spam', { refundKey: REFUND_KEYS.NOT_LOADED, keepCount: sentCount })
          .catch(() => ({ refunded: 0, ok: false }));
        if (!refundRes.ok) {
          console.error(`[SpamFilter] 발송 실패 환불 미완 testId=${testId} company=${companyId} — 수동 확인 필요`);
          void sendSystemAlert({ companyId: companyId, dedupKey: `spam-refund-miss:${testId}`, message: `스팸 검사 발송 실패 환불 미완 — company=${companyId} test=${testId} 수동 확인 필요` }).catch(() => undefined);
        }
        // 한 통도 못 나갔으면 검사를 끝낸다 — active로 남으면 폴링 없이 큐의 다음 검사를 막는다.
        if (sentCount === 0) {
          await query(`UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW() WHERE id = $1 AND status = 'active'`, [testId]).catch(() => undefined);
        }
      }
      throw sendErr;
    }

    // 7) 15초 폴링 — QTmsg 성공 확인 후 10초 대기 + 검사 시작 뒤 45초가 지나도 앱 미수신이면 BLOCKED
    //    ★ 2026-10-02 확정 시점 = CT(spamBlockedDue). 종전에는 30초쯤에 확정해, 보고가 늦은 폰의 수신이 「막혔어요」로 떴다
    // qtmsgSuccessTime: 각 result row별 QTmsg 성공이 처음 확인된 시점 기록
    const qtmsgSuccessTime = new Map<string, number>();
    const BLOCKED_GRACE_MS = 10000; // QTmsg 성공 후 앱 리포트 대기 시간 (10초)

    const pollInterval = setInterval(async () => {
      try {
        // 아직 active인지 확인
        const activeCheck2 = await query(
          `SELECT id, created_at FROM spam_filter_tests WHERE id = $1 AND status = 'active'`,
          [testId]
        );
        if (activeCheck2.rows.length === 0) {
          clearInterval(pollInterval);
          return;
        }

        // 미수신 건 조회
        const unreceived = await query(
          `SELECT id, phone, message_type FROM spam_filter_test_results
           WHERE test_id = $1 AND received = false AND result IS NULL`,
          [testId]
        );

        if (unreceived.rows.length === 0) {
          clearInterval(pollInterval);
          await query(
            `UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW()
             WHERE id = $1 AND status = 'active'`,
            [testId]
          );
          return;
        }

        // QTmsg 결과 조회 — ★ 2026-09-26 한줄로 V2 m003 CT(라이브 + 이번 달·지난달 로그 · 큐 워커와 같은 함수)
        const mqRows = await fetchSpamQtmsgRows(testId);

        let updatedCount = 0;
        let wroteFailed = false;
        try {
          for (const row of unreceived.rows) {
            const mType = toQtmsgType(row.message_type);
            const mqMatch = mqRows.find(
              (m: any) => m.dest_no === row.phone && m.msg_type === mType
            );

            if (!mqMatch) continue; // 아직 QTmsg 결과 없음

            const sc = Number(mqMatch.status_code);
            let result: string | null = null;

            if (SUCCESS_CODES.includes(sc)) {
              // 이통사 전달 성공 + 앱 미수신 → 10초 grace period 후 BLOCKED
              const rowKey = row.id;
              if (!qtmsgSuccessTime.has(rowKey)) {
                // 첫 확인 — 시점 기록, 다음 폴링까지 대기
                qtmsgSuccessTime.set(rowKey, Date.now());
                console.log(`[SpamFilter] QTmsg 성공 확인 — row=${rowKey}, phone=${row.phone}, carrier=${row.message_type}, 10초 대기 시작`);
                result = null;
              } else if (spamBlockedDue({
                nowMs: Date.now(),
                startedAtMs: new Date(activeCheck2.rows[0].created_at).getTime(),
                successSeenAtMs: qtmsgSuccessTime.get(rowKey),
                graceMs: BLOCKED_GRACE_MS,
              })) {
                // 유예 10초 + 검사 시작 뒤 45초 경과 — 앱 미수신 → 확인 중(★ 2026-11-01 B1-4 · 차단은 확인 문자가 가른다)
                result = deliveredUnreportedResult();
                console.log(`[SpamFilter] 확인 중 판정 — row=${rowKey}, phone=${row.phone} (QTmsg 성공 후 ${Math.round((Date.now() - qtmsgSuccessTime.get(rowKey)!) / 1000)}초 경과, 앱 미수신)`);
              } else {
                // 아직 확정할 때가 아니다 — 계속 대기
                result = null;
              }
            } else if (PENDING_CODES.includes(sc)) {
              result = null; // 아직 대기 중
            } else {
              result = SPAM_RESULT.FAILED; // 이통사 실패
            }

            if (result) {
              // ★ 2026-09-29 차수 5 — 아직 판정 안 된 행만(CT) · 이번에 쓴 때만 센다
              const w = await decideSpamResult(result, row.id);
              if (w > 0) {
                updatedCount++;
                if (result === SPAM_RESULT.FAILED) wroteFailed = true;
              }
            }
          }
        } finally {
          // ★ 2026-09-26 한줄로 V2 m042 — 이번 회차에 발송 실패를 썼으면 그만큼 선불 환불(누적 목표 · 재호출 안전) · 뒤 행 기록이 던져도 부른다(Codex 1R)
          if (wroteFailed) await refundSpamSendFailures(testId);
        }

        // 전부 처리됐으면 완료
        const remaining = await query(
          `SELECT id FROM spam_filter_test_results
           WHERE test_id = $1 AND received = false AND result IS NULL`,
          [testId]
        );
        if (remaining.rows.length === 0) {
          clearInterval(pollInterval);
          await query(
            `UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW()
             WHERE id = $1 AND status = 'active'`,
            [testId]
          );
          return;
        }

        // 최종 안전장치 타임아웃 (TEST_TIMEOUT_MS 초과) — 비정상 상황 대비
        const elapsed2 = spamTestRunElapsedMs(testId, activeCheck2.rows[0].created_at);   // ★ C103 공용 CT(즉시 실행 = 등록 시각 그대로)
        if (elapsed2 > TEST_TIMEOUT_MS) {
          clearInterval(pollInterval);
          // 아직 미판정 건 일괄 처리
          for (const row of remaining.rows) {
            const rowKey = row.id;
            let finalResult: string;
            if (qtmsgSuccessTime.has(rowKey)) {
              finalResult = deliveredUnreportedResult(); // ★ 2026-11-01 B1-4 — 전달 성공 + 보고 없음 = 확인 중(공용 판정)
            } else {
              finalResult = SPAM_RESULT.TIMEOUT; // QTmsg 결과조차 없으면 TIMEOUT
            }
            await decideSpamResult(finalResult, row.id);
          }
          await query(
            `UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW()
             WHERE id = $1 AND status = 'active'`,
            [testId]
          );
        }
      } catch (err) {
        console.error('[SpamFilter] 폴링 처리 오류:', err);
      }
    }, 15000);

    // 안전장치: 타임아웃 + 여유 60초 후 강제 종료
    setTimeout(() => { clearInterval(pollInterval); }, TIMEOUTS.spamFilterSafety);

    res.json({
      success: true,
      testId,
      totalCount: spamSendCount,
      message: `스팸 검사 시작 (${messageTypes.join('/')} ${spamSendCount}건)`,
      timeoutSeconds: TEST_TIMEOUT_MS / 1000,
      deducted: spamDeductAmount,
      trial: trialMode,
    });

  } catch (err) {
    console.error('[SpamFilter] 테스트 요청 오류:', err);
    res.status(500).json({ error: '테스트 요청 중 오류가 발생했습니다.' });
  }
});

// ============================================================
// [POST] /api/spam-filter/report — 앱 수신 리포트
// ============================================================
router.post('/report', async (req: Request, res: Response) => {
  // 요청이 도착한 시각 — 문자를 받은 때를 계산하는 기준이다. 아래의 어떤 대기(인증 · 단말 갱신 · DB 연결)보다 먼저 잡는다
  const arrivedAtMs = Date.now();
  try {
    // ageMs(받은 뒤 지난 시간) · attempt · appVersion = 앱 1.2 부터 싣는다(1.1 은 없다)
    const { deviceId, senderNumber, messageContent, messageType, ageMs, attempt, appVersion } = req.body;

    // 1) 앱 토큰 인증 — spamAppTokenVerdict(req.headers['x-spam-token'])
    const rejected = rejectSpamAppRequest(req, res);
    if (rejected) return rejected;
    if (!deviceId || !senderNumber) {
      return res.status(400).json({ error: '필수 항목 누락' });
    }

    // 2) 디바이스 확인 + last_seen 업데이트
    //   ★ 2026-11-01 B1-4(DDL-E · Codex 설계 4R #2) — 본문이 있는 보고면 같은 문장에서 last_body_report_at 도(짝짓기 전 · 확인 문자 자격 = 7일 안)
    //   칸이 없으면(DDL 전) last_seen_at 만 · 503 없음(보고 경로를 막지 않는다)
    const hasBody = typeof messageContent === 'string' && messageContent.trim() !== '';
    const bodyCol = hasBody && (await spamProbeSchemaReady().catch(() => ({ probes: false, body: false }))).body;
    const deviceResult = await query(
      `UPDATE spam_filter_devices SET last_seen_at = NOW()${bodyCol ? ', last_body_report_at = NOW()' : ''}
       WHERE device_id = $1 AND is_active = true
       RETURNING id, carrier, phone`,
      [deviceId]
    );
    if (deviceResult.rows.length === 0) {
      return res.status(404).json({ error: '등록되지 않은 디바이스' });
    }
    const device = deviceResult.rows[0];

    // 3) 이 보고가 어느 검사의 것인가 — CT(spam-test-queue resolveSpamReportTest) 하나가 고른다
    //    ★ 2026-10-02: 문안 대조에서 통신사 머리말([Web발신])을 뗀다 · 닫힌 검사도 문안이 같으면 늦은 보고로 반영한다 ·
    //      문자를 받은 뒤에 만들어진 검사는 후보에서 뺀다(받은 때 = 요청 도착 시각 − 앱이 잰 「받은 뒤 지난 시간」 · 폰 시계의 시각은 쓰지 않는다).
    //      종전 규칙(진행 중 하나 · 여럿이면 이 단말의 가장 최근)은 그 뒤에 그대로다.
    const senderClean = String(senderNumber).replace(/\D/g, '');
    // SMS/LMS 타입: 앱이 보내는 messageType 직접 사용
    const detectedType = (messageType === 'LMS') ? 'LMS' : 'SMS';
    const reportAgeMs = parseReportAgeMs(ageMs);
    // 앱 1.2 가 실어 보내는 값 — 받은 지 얼마 만에 · 몇 번째 시도로 닿았는가(1.1 은 없다)
    const reportAge = reportAgeMs === null ? '' : ` age=${Math.round(reportAgeMs / 1000)}s`;
    const reportTry = /^\d{1,4}$/.test(String(attempt ?? '')) ? ` try=${attempt}` : '';
    const reportApp = /^[0-9.]{1,10}$/.test(String(appVersion ?? '')) ? ` app=${appVersion}` : '';

    console.log(`[SpamFilter] 리포트 수신 — device=${device.phone}(${device.carrier}), sender=${senderClean}${reportAge}${reportTry}${reportApp}`);

    // ★ 2026-11-01 B1-4 — 확인 문자 보고가 먼저(그 확인 문자 하나에만 붙는다 · 다른 검사를 통과시키지 않는다) ·
    //   확인 문자를 쓰는 단말의 본문 없는 보고는 어떤 검사에도 붙이지 않는다(가를 수 없다 · Codex 설계 2R #3 · 3R #3)
    const probe = await matchProbeReport({
      devicePhone: device.phone, carrier: device.carrier,
      messageContent: typeof messageContent === 'string' ? messageContent : '',
    });
    if (probe !== 'none') {
      console.log(`[SpamFilter] 리포트 = ${probe === 'probe' ? '확인 문자' : '본문 없는 보고(확인 문자 단말 · 무시)'} — device=${device.phone}(${device.carrier})${reportAge}`);
      return res.json({ success: true, matched: probe === 'probe', probe: probe === 'probe' });
    }

    const target = await resolveSpamReportTest({
      senderClean,
      devicePhone: device.phone,
      carrier: device.carrier,
      messageType: detectedType,
      messageContent: typeof messageContent === 'string' ? messageContent : '',
      receivedAtMs: spamReportReceivedAt(arrivedAtMs, reportAgeMs),
    });
    if (!target) {
      console.log(`[SpamFilter] 리포트 매칭 없음 — sender=${senderClean}, device=${device.phone}, carrier=${device.carrier}, type=${detectedType}${reportAge}`);
      return res.json({ success: true, matched: false, message: '매칭되는 테스트가 없습니다.' });
    }
    const testId = target.testId;

    console.log(`[SpamFilter] 리포트 매칭 성공 — testId=${testId}, carrier=${device.carrier}, type=${detectedType}, via=${target.via}${target.late ? ', late' : ''}`);

    // 5) 결과 업데이트
    const stamped = await spamStampReady().catch(() => false);
    const updateResult = await query(
      `UPDATE spam_filter_test_results
       SET received = true, received_at = NOW(), result = $4${stamped ? ', first_result = COALESCE(first_result, $4), decided_at = NOW()' : ''}
       WHERE test_id = $1 AND carrier = $2 AND message_type = $3 AND phone = $5 AND received = false
         AND (result IS NULL OR result <> $6)
       RETURNING id`,
      // ★ 2026-09-26 한줄로 V2 m041 — 단말 번호까지 맞춘다(같은 통신사 단말이 2대면 한 대의 수신이 두 행을 통과로 만들었다)
      // ★ 2026-09-29 한줄로 V2 차수 5(m042 1R 범위 밖) — 통신사가 발송 실패로 확정한 행(failed)은 앱 보고로 바꾸지 않는다.
      //   후보가 하나면 해시 없이 매칭하므로 이전 검사의 늦은 보고가 새 검사의 실패 행을 통과로 덮었다 → 청구 판정(failed 여부)이 뒤집혔다.
      [testId, device.carrier, detectedType, SPAM_RESULT.PASS, device.phone, SPAM_RESULT.FAILED]
    );
    const updated = (updateResult.rowCount ?? 0) > 0;
    // ★ 2026-10-02 닫힌 검사의 차단·시간초과 행이 늦은 보고로 통과가 됐다 — 건수를 세는 로그(청구는 그대로: 통과·차단·시간초과 모두 청구 대상)
    if (target.late && updated) {
      console.log(`[SpamFilter] 늦은 보고로 판정 정정 — testId=${testId}, carrier=${device.carrier}, type=${detectedType}${reportAge}${reportTry}${reportApp}`);
      // ★ 2026-11-11 C125 — 이 정정으로 검사가 전부 통과가 됐으면, 그 검사 때문에 15분 대기 중인 대행발송 건을 바로 이어 가게 한다.
      //   보고 응답과 무관하다(기다리지 않는다 · 실패해도 보고는 성공 · 대기는 옛 그대로 15분 뒤 풀린다).
      void recoverAgencySpamErrors(testId).catch((e: any) => console.warn('[SpamFilter] 대행발송 대기 해제 실패:', e?.message || e));
    }

    // 6) 모든 결과 수신 완료 체크 → 즉시 completed 전환
    const pendingCheck = await query(
      `SELECT COUNT(*) as cnt FROM spam_filter_test_results
       WHERE test_id = $1 AND received = false AND result IS NULL`,
      [testId]
    );
    if (parseInt(pendingCheck.rows[0].cnt) === 0) {
      // 진행 중인 검사만 닫는다 — 늦은 보고가 이미 닫힌 검사의 완료 시각을 덮지 않게(★1002)
      await query(
        `UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW()
         WHERE id = $1 AND status = 'active'`,
        [testId]
      );
    }

    res.json({
      success: true,
      matched: true,
      testId,
      carrier: device.carrier,
      messageType: detectedType,
      updated,
      late: target.late
    });

  } catch (err) {
    console.error('[SpamFilter] 리포트 처리 오류:', err);
    res.status(500).json({ error: '리포트 처리 중 오류가 발생했습니다.' });
  }
});

// ============================================================
// [GET] /api/spam-filter/active-test — 진행 중인 테스트 조회 (모달 복원용)
// ============================================================
router.get('/active-test', authenticate, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;

    // 사용자별 active 테스트 조회
    const activeTest = await query(
      `SELECT t.id, t.callback_number, t.message_content_sms, t.message_content_lms,
              t.status, t.created_at
       FROM spam_filter_tests t
       WHERE t.user_id = $1 AND t.status = 'active' AND ${notAutoSpamSourceSql('t.source')}   -- ★ 1018 수동 창이 자동 검사를 복원하지 않는다
       ORDER BY t.created_at DESC LIMIT 1`,
      [userId]
    );

    if (activeTest.rows.length === 0) {
      return res.json({ active: false });
    }

    const test = activeTest.rows[0];

    // 타임아웃 체크 · ★ C103 F1(Codex 구현 1R) 검사가 돈 시간 = 공용 CT(줄에서 기다린 시간 제외)
    const elapsed = spamTestRunElapsedMs(test.id, test.created_at);
    if (elapsed > TEST_TIMEOUT_MS) {
      // 이미 만료 → 완료 처리 (미판정 건 timeout 처리)
      const stillUnresolved = await query(
        `SELECT id FROM spam_filter_test_results
         WHERE test_id = $1 AND received = false AND result IS NULL`,
        [test.id]
      );
      for (const row of stillUnresolved.rows) {
        await decideSpamResult(SPAM_RESULT.TIMEOUT, row.id);
      }
      await query(
        `UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW()
         WHERE id = $1 AND status = 'active'`,
        [test.id]
      );
      return res.json({ active: false });
    }

    // 결과 조회
    const results = await query(
      `SELECT carrier, message_type, received, received_at, result
       FROM spam_filter_test_results
       WHERE test_id = $1
       ORDER BY carrier, message_type`,
      [test.id]
    );

    const remainingMs = TEST_TIMEOUT_MS - elapsed;

    res.json({
      active: true,
      testId: test.id,
      createdAt: test.created_at,
      remainingSeconds: Math.ceil(remainingMs / 1000),
      results: results.rows
    });

  } catch (err) {
    console.error('[SpamFilter] active-test 조회 오류:', err);
    res.status(500).json({ error: '조회 중 오류가 발생했습니다.' });
  }
});

// ============================================================
// [POST] /api/spam-filter/recent-check — 이 문안을 최근 24시간 안에 검사했는가 (★2026-09-25)
//   직접발송 [전송하기] 직전 경고 창이 쓴다. 화면 기억이 아니라 **검사 원장**으로 판정한다(새로고침·다른 화면 검사도 인정).
//   같은 회사 · 같은 발신번호 · 같은 문안(공백 무시 = 해시와 같은 정규화) · 같은 종류(단문/장문).
//   ⛔ 조회만 한다. 검사를 만들거나 바꾸지 않는다.
// ============================================================
router.post('/recent-check', authenticate, async (req: Request, res: Response) => {
  try {
    const companyId = (req as any).user.companyId;
    const { callbackNumber, messageType, messageContentSms, messageContentLms } = req.body || {};
    const isLms = messageType === 'LMS' || messageType === 'MMS';
    const norm = normalizeContent(String((isLms ? messageContentLms : messageContentSms) || ''));
    const cb = String(callbackNumber || '').replace(/\D/g, '');
    if (!cb || !norm) return res.json({ checked: false });

    // ⛔ 검사 행에는 단문·장문 문안이 둘 다 저장되지만 실제로 보낸 것은 한 종류다(결과 행의 message_type).
    //   그 종류로 실제 보낸 결과가 있는 검사만 인정한다 — 단문으로 검사하고 장문으로 바꿨는데 "검사함"으로 나오면 안 된다.
    const sentType = isLms ? 'LMS' : 'SMS';
    const found = await query(
      `SELECT t.id, t.status, t.created_at, t.source
         FROM spam_filter_tests t
        WHERE t.company_id = $1
          AND REPLACE(t.callback_number, '-', '') = $2
          AND t.created_at > NOW() - INTERVAL '24 hours'
          AND regexp_replace(COALESCE(${isLms ? 't.message_content_lms' : 't.message_content_sms'}, ''), '[[:space:]]+', '', 'g') = $3
          AND EXISTS (SELECT 1 FROM spam_filter_test_results r WHERE r.test_id = t.id AND r.message_type = $4)
          AND ${spamCustomerTestSql('t')}   -- ★ 1124 확인 판(한 통신사 결과만)은 「검사함」으로 읽지 않는다
        ORDER BY t.created_at DESC
        LIMIT 1`,
      [companyId, cb, norm, sentType],
    );
    if (found.rows.length === 0) return res.json({ checked: false });
    const test = found.rows[0];
    const results = await query(
      `SELECT carrier, phone, received, result FROM spam_filter_test_results WHERE test_id = $1 AND message_type = $2 ORDER BY carrier`,
      [test.id, sentType],
    );
    // ★Codex 4R·5R: 발송이 중간에 끊긴 검사는 결과 행이 일부만 있다 — 지금 쓰는 테스트폰 중 행이 없는 것을 "결과 없음"으로 채워 판정한다
    const devices = await query(`SELECT carrier, phone FROM spam_filter_devices WHERE is_active = true`);
    const rows = withExpectedSpamDevices(results.rows, devices.rows);
    // 진행 중인데 시간을 넘긴 건은 끝난 것으로 본다(판정만 · 행은 기존 정리 경로가 닫는다)
    const expired = test.status === 'active' && spamTestRunElapsedMs(test.id, test.created_at) > TEST_TIMEOUT_MS;   // ★ C103 공용 CT(줄에서 기다린 시간 제외)
    const verdict = judgeSpamVerdict(expired ? 'completed' : String(test.status), rows);
    // ★ 2026-11-24 D3 — 막힌 글이면 확인 결과 한 줄(확정된 확인 판 결과 · 없으면 의심 부분) · 실패해도 경고는 그대로(줄만 없음)
    let hintLine = '';
    if (verdict === 'blocked') {
      try {
        const h = await buildSpamBlockHints(String(test.id));
        hintLine = h ? spamHintLine(h) : '';
      } catch (e: any) {
        console.warn('[SpamFilter] 막힌 부분 한 줄 계산 실패(줄 없이 응답):', e?.message || e);
      }
    }
    return res.json({
      hintLine,
      checked: true,
      testId: test.id,
      verdict,
      checkedAt: test.created_at,
      trial: test.source === SPAM_TRIAL_SOURCE,
      blockedCarriers: [...new Set(rows.filter((r) => r.result === 'blocked').map((r) => r.carrier))],
      // 받지 못한 곳(시간 초과·전달 실패·보내지 못한 테스트폰) — 화면 "결과 없는 통신사" 안내
      missingCarriers: [...new Set(rows
        .filter((r) => !r.received && r.result !== 'pass' && r.result !== 'blocked')
        .map((r) => r.carrier))],
    });
  } catch (err) {
    console.error('[SpamFilter] 최근 검사 조회 오류:', err);
    // 조회 실패는 "안 했다"로 보지 않는다 — 화면이 경고를 띄울지 판단하지 못한 채로 두지 않게 모름으로 돌려준다
    return res.json({ checked: false, unknown: true });
  }
});

// ============================================================
// [GET] /api/spam-filter/tests — 내 테스트 이력 조회
// ============================================================
router.get('/tests', authenticate, spamFilterHandlers.tests = async (req: Request, res: Response) => {
  try {
    const companyId = (req as any).user.companyId;
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    const limit = 10;
    const offset = (page - 1) * limit;

    // mine=true: 본인 테스트만 조회
    // ★ 2026-09-27 한줄로 V2 m044(SCOPE) — 담당자는 mine과 무관하게 본인 것만(관리자 = 회사 전체 · mine이면 본인)
    const userId = (req as any).user.userId;
    const ownerId = resolveOwnerScope(req);
    const mineOnly = req.query.mine === 'true' || !!ownerId;
    const whereClause = mineOnly
      ? 'WHERE t.company_id = $1 AND t.user_id = $4'
      : 'WHERE t.company_id = $1';
    const baseParams = mineOnly ? [companyId, limit, offset, userId] : [companyId, limit, offset];
    const countParams = mineOnly ? [companyId, userId] : [companyId];
    const countWhere = mineOnly
      ? 'WHERE t.company_id = $1 AND t.user_id = $2'
      : 'WHERE t.company_id = $1';

    // ★ 1124 확인 판(우리 쪽 진단 · 사람이 건 검사가 아님)은 목록 · 개수에서 뺀다(spamCustomerTestSql · 설계서 §10-1)
    const countResult = await query(
      `SELECT COUNT(*) FROM spam_filter_tests t ${countWhere} AND ${spamCustomerTestSql('t')}`,
      countParams
    );

    const tests = await query(
      `SELECT t.id, t.callback_number, t.status, t.created_at, t.completed_at,
              t.message_content_sms, t.message_content_lms, t.source,
              u.name as user_name,
              (SELECT COUNT(*) FROM spam_filter_test_results r WHERE r.test_id = t.id AND r.received = true) as received_count,
              (SELECT COUNT(*) FROM spam_filter_test_results r WHERE r.test_id = t.id) as total_count,
              (SELECT COALESCE(json_agg(json_build_object('carrier', r.carrier, 'received', r.received, 'result', r.result) ORDER BY r.carrier), '[]'::json)
                 FROM spam_filter_test_results r WHERE r.test_id = t.id) as results
       FROM spam_filter_tests t
       JOIN users u ON u.id = t.user_id
       ${whereClause} AND ${spamCustomerTestSql('t')}
       ORDER BY t.created_at DESC
       LIMIT $2 OFFSET $3`,
      baseParams
    );

    // ★ 2026-11-24 D4 — 막힌 검사 줄에 「의심: 글 속 주소」(저장 글에 주소가 있을 때 · 순수 계산 · 읽기 0)
    const rowsWithHint = tests.rows.map((t: any) => {
      const blocked = Array.isArray(t.results) && t.results.some((r: any) => r?.result === SPAM_RESULT.BLOCKED);
      return { ...t, hint: blocked && textHasUrl(String(t.message_content_lms || t.message_content_sms || '')) ? 'url' : null };
    });
    res.json({
      tests: rowsWithHint,
      total: parseInt(countResult.rows[0].count),
      page,
      totalPages: Math.ceil(parseInt(countResult.rows[0].count) / limit)
    });

  } catch (err) {
    console.error('[SpamFilter] 이력 조회 오류:', err);
    res.status(500).json({ error: '조회 중 오류가 발생했습니다.' });
  }
});

// ============================================================
// [GET] /api/spam-filter/tests/:id — 테스트 상세 결과
// ============================================================
router.get('/tests/:id', authenticate, async (req: Request, res: Response) => {
  try {
    const companyId = (req as any).user.companyId;
    const testId = req.params.id;

    // ★ 2026-09-27 한줄로 V2 m044(SCOPE) — 담당자는 본인 검사만(단건에는 첫 수신자 고객 정보가 있다 · 범위 밖 = 없는 것과 같게 404)
    const ownerId = resolveOwnerScope(req);
    const test = await query(
      `SELECT t.*, u.name as user_name
       FROM spam_filter_tests t
       JOIN users u ON u.id = t.user_id
       WHERE t.id = $1 AND t.company_id = $2${ownerId ? ' AND t.user_id = $3' : ''}`,
      ownerId ? [testId, companyId, ownerId] : [testId, companyId]
    );
    if (test.rows.length === 0) {
      return res.status(404).json({ error: '테스트를 찾을 수 없습니다.' });
    }

    const results = await query(
      `SELECT carrier, message_type, received, received_at, result, phone
       FROM spam_filter_test_results
       WHERE test_id = $1
       ORDER BY carrier, message_type`,
      [testId]
    );
    // ★ 2026-09-29 한줄로 V2 차수 5 — 발송 실패 행에 사유(게이트웨이 반려 / 통신사 실패)를 붙인다. 실패 행이 있을 때만 결과 코드를 읽는다
    //   (폴링과 같은 CT · 같은 매칭 = 단말 번호 + 유형). 코드를 못 찾으면(오래돼 로그 밖 등) 사유 없이 보낸다 = 옛 문구.
    //   단말 번호는 매칭에만 쓰고 응답에서 뺀다.
    let failDetails = new Map<number, ReturnType<typeof spamFailDetail>>();
    if (results.rows.some((r: any) => r.result === SPAM_RESULT.FAILED)) {
      try {
        const mqRows = await fetchSpamQtmsgRows(testId);
        results.rows.forEach((r: any, i: number) => {
          if (r.result !== SPAM_RESULT.FAILED) return;
          const m = mqRows.find((q: any) => q.dest_no === r.phone && q.msg_type === toQtmsgType(r.message_type));
          if (m && Number.isFinite(Number(m.status_code))) failDetails.set(i, spamFailDetail(Number(m.status_code)));
        });
      } catch (e: any) {
        console.warn('[SpamFilter] 실패 사유 조회 실패(사유 없이 응답):', e?.message || e);
        failDetails = new Map();
      }
    }
    const resultRows = results.rows.map(({ phone: _phone, ...r }: any, i: number) => ({ ...r, ...(failDetails.get(i) || {}) }));

    // 타임아웃 체크 (active인데 3분 초과 시 자동 완료 처리)
    const testData = test.rows[0];
    if (testData.status === 'active') {
      const elapsed = spamTestRunElapsedMs(testId, testData.created_at);   // ★ C103 F1(Codex 구현 1R) 공용 CT
      if (elapsed > TEST_TIMEOUT_MS) {
        // 미판정 건 timeout 처리
        const stillUnresolved = await query(
          `SELECT id FROM spam_filter_test_results
           WHERE test_id = $1 AND received = false AND result IS NULL`,
          [testId]
        );
        for (const row of stillUnresolved.rows) {
          await decideSpamResult(SPAM_RESULT.TIMEOUT, row.id);
        }
        await query(
          `UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW()
           WHERE id = $1`,
          [testId]
        );
        testData.status = 'completed';
      }
    }

    // ★ 2026-11-24 D1 · D2 — 막힌 통신사가 있으면 막혔을 수 있는 부분 · 확인 판 상태 · 다음 판 자격(이 사용자 기준) · 실패하면 hints 없이(화면 깨짐 0)
    let hints: Awaited<ReturnType<typeof spamHintsResponse>> | null = null;
    if (testData.status === 'completed' && resultRows.some((r: any) => r.result === SPAM_RESULT.BLOCKED)) {
      try {
        const h = await buildSpamBlockHints(String(testId));
        if (h) hints = await spamHintsResponse(h, String((req as any).user.userId));
      } catch (e: any) {
        console.warn('[SpamFilter] 막힌 부분 계산 실패(hints 없이 응답):', e?.message || e);
      }
    }
    res.json({
      test: testData,
      hints,
      results: resultRows,
      // ★ 2026-11-01 B1-4 — 확인 중 행이 있으면 화면은 이 시각까지 15초마다 다시 읽는다(넘으면 「결과를 받지 못했어요」로 멈춤)
      finalBy: spamTestFinalBy(testData.completed_at, resultRows),
    });

  } catch (err) {
    console.error('[SpamFilter] 상세 조회 오류:', err);
    res.status(500).json({ error: '조회 중 오류가 발생했습니다.' });
  }
});

// ============================================================
// ★ 2026-11-26 C164(설계서 docs/2026-11-25-spam-diag-rewrite-design.md §8 · §9-1) — 막힌 글의 「닿는 글 찾기」
//   [POST] /tests/:id/rewrite { body, subject }       지금 작성 칸 글 · 제목을 원문으로 첫 판(표현을 바꾼 글)을 막힌 통신사로 보낸다 · 그 뒤는 서버가 이어 돌린다
//   [POST] /tests/:id/rewrite/next { choice }          주소 물음의 답(url = 주소도 바꿔서 확인 · rewrite = 주소는 그대로 두고 글을 새로 써서 확인)
//   [POST] /tests/:id/fix-apply { body, subject }      찾은 글의 바꿈을 지금 작성 칸 글에 넣은 글을 돌려준다(저장 0 · 보내기 0)
//   사람이 누르는 발송 입구라 demoBlock · 사용자 범위 = /tests/:id 와 같다(사람이 건 검사만 · 자동 검사의 진단은 그 길이 맡는다) ·
//   자격(스위치 · 부모 · 보낸 글 · 소유 · 닫힘 · 발신번호 권한 · 하루 상한)은 판 CT 한 곳 · 고객 무료(차감 0). 옛 /diagnose(의심 부분을 뺀 글)는 없앴다.
// ============================================================
router.post('/tests/:id/rewrite', authenticate, demoBlock, async (req: Request, res: Response) => {
  try {
    const parentId = await ownManualSpamTestId((req as any).user.companyId, String(req.params.id || ''), resolveOwnerScope(req));
    const body = typeof req.body?.body === 'string' ? req.body.body : '';
    const subject = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject : null;
    if (!parentId || !body.trim() || body.length > 5000) return res.status(parentId ? 400 : 404).json({ ok: false, error: parentId ? diagReasonText(null) : '검사를 찾을 수 없어요.' });
    const r = await startScreenRewrite({ parentTestId: parentId, actorUserId: String((req as any).user.userId), template: { body, subject } });
    if (r.ok) return res.json({ ok: true });
    return res.status(409).json({ ok: false, reason: r.reason, error: diagReasonText(r.reason) });
  } catch (err: any) {
    if (isDiagColumnMissing(err)) {
      return res.status(503).json({ ok: false, ...migrationPendingBody('spam_filter_tests ALTER(diag_plan)') });   // db_alter_safety_net · 공용 문장(줄표 0)
    }
    console.error('[SpamFilter] 닿는 글 찾기 시작 오류:', err?.message || err);
    return res.status(500).json({ ok: false, error: diagReasonText(null) });
  }
});

router.post('/tests/:id/rewrite/next', authenticate, demoBlock, async (req: Request, res: Response) => {
  try {
    const parentId = await ownManualSpamTestId((req as any).user.companyId, String(req.params.id || ''), resolveOwnerScope(req));
    const choice = req.body?.choice;
    if (!parentId || (choice !== 'url' && choice !== 'rewrite')) return res.status(parentId ? 400 : 404).json({ ok: false, error: parentId ? diagReasonText(null) : '검사를 찾을 수 없어요.' });
    const r = await nextScreenRewrite({ parentTestId: parentId, actorUserId: String((req as any).user.userId), choice });
    if (r.ok) return res.json({ ok: true });
    return res.status(409).json({ ok: false, reason: r.reason, error: diagReasonText(r.reason) });
  } catch (err: any) {
    if (isDiagColumnMissing(err)) {
      return res.status(503).json({ ok: false, ...migrationPendingBody('spam_filter_tests ALTER(diag_plan)') });   // db_alter_safety_net
    }
    console.error('[SpamFilter] 닿는 글 찾기 다음 판 오류:', err?.message || err);
    return res.status(500).json({ ok: false, error: diagReasonText(null) });
  }
});

router.post('/tests/:id/fix-apply', authenticate, async (req: Request, res: Response) => {
  try {
    const parentId = await ownManualSpamTestId((req as any).user.companyId, String(req.params.id || ''), resolveOwnerScope(req));
    const body = typeof req.body?.body === 'string' ? req.body.body : '';
    const subject = typeof req.body?.subject === 'string' ? req.body.subject : null;
    if (!parentId) return res.status(404).json({ ok: false, error: '검사를 찾을 수 없어요.' });
    const r = await applyScreenFix({ parentTestId: parentId, current: { body, subject } });
    if (r.ok) return res.json({ ok: true, body: r.body, subject: r.subject, smsTooLongText: SPAM_FIX_TEXT.smsTooLong });
    return res.status(409).json({ ok: false, reason: r.reason, error: r.reason === 'changed' ? SPAM_FIX_TEXT.changed : diagReasonText(null) });
  } catch (err: any) {
    if (isDiagColumnMissing(err)) {
      return res.status(503).json({ ok: false, ...migrationPendingBody('spam_filter_tests ALTER(diag_plan)') });   // db_alter_safety_net
    }
    console.error('[SpamFilter] 찾은 글 받기 오류:', err?.message || err);
    return res.status(500).json({ ok: false, error: diagReasonText(null) });
  }
});

// ============================================================
// [POST] /api/spam-filter/devices — 테스트폰 디바이스 등록 (앱)
// ============================================================
router.post('/devices', async (req: Request, res: Response) => {
  try {
    // 앱 토큰 인증 — spamAppTokenVerdict(req.headers['x-spam-token'])
    const rejected = rejectSpamAppRequest(req, res);
    if (rejected) return rejected;

    const { deviceId, carrier, phone, deviceName } = req.body;
    if (!deviceId || !carrier || !phone) {
      return res.status(400).json({ error: '필수 항목 누락 (deviceId, carrier, phone)' });
    }
    if (!['SKT', 'KT', 'LGU'].includes(carrier)) {
      return res.status(400).json({ error: '통신사는 SKT, KT, LGU 중 하나여야 합니다.' });
    }

    // UPSERT
    const result = await query(
      `INSERT INTO spam_filter_devices (device_id, carrier, phone, device_name, last_seen_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (device_id) DO UPDATE SET
         carrier = $2, phone = $3, device_name = $4,
         is_active = true, last_seen_at = NOW()
       RETURNING id, device_id, carrier, phone`,
      [deviceId, carrier, phone, deviceName || null]
    );

    res.json({ success: true, device: result.rows[0] });

  } catch (err) {
    console.error('[SpamFilter] 디바이스 등록 오류:', err);
    res.status(500).json({ error: '디바이스 등록 중 오류가 발생했습니다.' });
  }
});

// ============================================================
// [GET] /api/spam-filter/admin/devices — 슈퍼관리자: 디바이스 목록
// ============================================================
router.get('/admin/devices', authenticate, async (req: Request, res: Response) => {
  try {
    if ((req as any).user.userType !== 'super_admin') {
      return res.status(403).json({ error: '권한이 없습니다.' });
    }

    const devices = await query(
      `SELECT * FROM spam_filter_devices ORDER BY carrier, created_at`
    );

    res.json({ devices: devices.rows });

  } catch (err) {
    console.error('[SpamFilter] 디바이스 목록 오류:', err);
    res.status(500).json({ error: '조회 중 오류가 발생했습니다.' });
  }
});

// ★ D103: 인라인 insertSmsQueue 삭제 → sms-queue.ts CT-04 컨트롤타워(insertTestSmsQueue) 사용

export default router;
