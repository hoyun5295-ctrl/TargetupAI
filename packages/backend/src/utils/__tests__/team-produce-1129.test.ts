// replaces: none
/**
 * Team 다리 만들기(한줄로AI 쪽) — 단위 · 계약(★ 2026-11-29 · 설계서 team-hanjullo docs/design.md §23-3 · §23-9)
 *   요청 · 응답 꼴 · 차감 합 · 토큰 역할값 · 사진 입구 판정(DM · 스튜디오) · 미리보기 기준 주소 · Team 시안 이미지 꼴 ·
 *   라우트 처리 함수 이름(몸은 라우트 자리 그대로) · 다리 CT 는 돈을 쓰지 않는다 · 포스터 장 시도 키 꼴
 */
import { afterAll, describe, it, expect, vi } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
// 스튜디오 임시 · 영구 자리 = 이 시험만의 폴더(불러올 때 굳는 값 · 저장소 uploads 를 건드리지 않음)
const STUDIO_TMP = vi.hoisted(() => {
  const root = `${process.env.TEMP || process.env.TMPDIR || '/tmp'}/tp-team-produce-${process.pid}`;
  process.env.STUDIO_TEMP_PATH = `${root}/temp`;
  process.env.INAPP_IMAGE_PATH = `${root}/inapp`;
  return root;
});
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { captureReply, requestAs } from '../reply-capture';
import { requestContext, setCreditEvent, getCreditUsed, getCreditEvent } from '../request-context';
import { tokenUserType } from '../login-issue';
import { dmImageFileOk, storeDmImage, DM_IMAGE_TYPE_ERROR } from '../dm/dm-image-upload';
import { addStudioSource, writeTempBuffer, studioPermanentName } from '../image-studio';
import { isValidAttemptToken } from '../one-line-facts';
import { withBase, fitTeamImage, answerOf, posterBody, produceDoor, TEAM_IMAGE_MAX_BYTES } from '../team-produce';
// 요금제 문은 열린 것으로(문 시험 = 그 뒤의 SNS ENV 문 · poster 갈래를 본다) · 나머지 plan-guard 는 그대로
vi.mock('../plan-guard', async (orig) => ({ ...(await orig<typeof import('../plan-guard')>()), loadPlanContext: async () => ({}), canUseFeature: () => ({ allowed: true }) }));

const SRC = path.resolve(__dirname, '..', '..');
const read = (...p: string[]) => fs.readFileSync(path.join(SRC, ...p), 'utf8');

describe('요청 · 응답 꼴(utils/reply-capture.ts)', () => {
  it('처리 함수가 status().json() 으로 쓴 값을 그대로 담는다 · 기본 200', () => {
    const a = captureReply();
    a.res.json({ success: true });
    expect(a.reply).toEqual({ status: 200, body: { success: true } });
    const b = captureReply();
    b.res.status(402).json({ code: 'INSUFFICIENT_CREDIT' });
    expect(b.reply).toEqual({ status: 402, body: { code: 'INSUFFICIENT_CREDIT' } });
    const req = requestAs({ companyId: 'c', userId: 'u', loginId: 'l', userType: 'company_user' }, { a: 1 });
    expect([req.user.userId, req.body.a, req.ip]).toEqual(['u', 1, '127.0.0.1']);
  });
});

describe('요청 칸의 차감 합(utils/request-context.ts)', () => {
  it('차감 성공마다 더한다 · 마지막 차감 칸(사후 토스트)은 그대로 · 요청 밖 = 0', async () => {
    const seen = await requestContext.run({ userId: 'u' }, async () => {
      setCreditEvent({ used: 2, balance: 10, source: 'a' });
      setCreditEvent({ used: 3, balance: 7, source: 'b' });
      return { sum: getCreditUsed(), last: getCreditEvent() };
    });
    expect(seen).toEqual({ sum: 5, last: { used: 3, balance: 7, source: 'b' } });
    expect(getCreditUsed()).toBe(0);
  });
});

describe('토큰 역할값(utils/login-issue.ts tokenUserType)', () => {
  it('DB admin = company_admin · 그 밖 = company_user · 발급 두 자리 · 업로드가 같은 함수', () => {
    expect([tokenUserType('admin'), tokenUserType('user'), tokenUserType('system'), tokenUserType(undefined)]).toEqual(['company_admin', 'company_user', 'company_user', 'company_user']);
    const issue = read('utils', 'login-issue.ts');
    expect((issue.match(/userType: tokenUserType\(user\.user_type\)/g) || []).length).toBe(2);
    expect(issue).not.toMatch(/user_type === 'admin' \? 'company_admin'/);
    expect(read('routes', 'upload.ts')).toContain('const uploaderType = tokenUserType(userTypeResult.rows[0]?.user_type);');
  });
});

describe('사진 입구 판정(설계서 §23-3 입구 표)', () => {
  it('DM · 이메일 = 확장자 목록 · 형식 목록을 따로(짝 안 봄) · GIF · 5MB 넘음 = 쓰지 않음 · 편집기 multer 와 같은 함수', () => {
    expect(dmImageFileOk('photo.jpg', 'image/png')).toBe(true);   // 지금 편집기처럼 통과
    expect(dmImageFileOk('a.webp', 'image/webp')).toBe(true);
    expect(dmImageFileOk('a.gif', 'image/gif')).toBe(false);
    expect(dmImageFileOk('a.png', 'image/gif')).toBe(false);
    expect(storeDmImage('c', { buffer: Buffer.from('x'), originalName: 'a.gif', mimetype: 'image/gif' })).toEqual({ ok: false, error: DM_IMAGE_TYPE_ERROR });
    expect(storeDmImage('c', { buffer: Buffer.alloc(5 * 1024 * 1024 + 1), originalName: 'a.jpg', mimetype: 'image/jpeg' })).toEqual({ ok: false, error: '파일 하나는 5MB 이하만 올릴 수 있어요.' });
    const up = read('utils', 'dm', 'dm-image-upload.ts');
    expect(up).toMatch(/fileFilter: \(_req, file, cb\) => \{\s*if \(dmImageFileOk\(file\.originalname, file\.mimetype\)\)/);
    expect(up).toMatch(/limits: DM_UPLOAD_LIMITS/);
  });
  it('스튜디오 제품 사진 = 이미지 꼴 · 10MB · 실제 내용 JPG · PNG · WEBP(쓰기 전 거름) · /upload-product 가 같은 함수', async () => {
    expect(await addStudioSource('c', { buffer: Buffer.from('x'), mimetype: 'text/plain' })).toEqual({ ok: false, status: 400, body: { success: false, error: '이미지 파일만 업로드할 수 있습니다.' } });
    expect(await addStudioSource('c', { buffer: Buffer.alloc(10 * 1024 * 1024 + 1), mimetype: 'image/jpeg' })).toEqual({ ok: false, status: 400, body: { success: false, error: '파일 하나는 10MB 이하만 올릴 수 있어요.' } });
    const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } }).gif().toBuffer();
    expect(await addStudioSource('t2900000-0000-4000-8000-000000000000', { buffer: gif, mimetype: 'image/gif' })).toEqual({ ok: false, status: 400, body: { success: false, error: 'JPG · PNG · WEBP 사진만 올릴 수 있어요.' } });
    const route = read('routes', 'image-studio.ts');
    const up = route.slice(route.indexOf("imageStudioRouter.post('/upload-product'"), route.indexOf("imageStudioRouter.post('/remove-bg'"));
    expect(up).toContain('const r = await addStudioSource(companyId, { buffer: file.buffer, mimetype: file.mimetype });');
    expect(up).not.toContain('sharp(');
    expect(route).toContain('const PRODUCT_UPLOAD_LIMITS = { fileSize: STUDIO_PRODUCT_MAX_BYTES, files: 1 };');
  });
});

describe('미리보기 · 그림 꼴', () => {
  it('미리보기 HTML 에 한줄로AI 공개 주소를 기준으로', () => {
    expect(withBase('<html><head><title>x</title></head></html>', 'https://hanjul.ai')).toBe('<html><head><base href="https://hanjul.ai/"><title>x</title></head></html>');
    expect(withBase('<div>x</div>', 'https://hanjul.ai')).toBe('<base href="https://hanjul.ai/"><div>x</div>');
  });
  it('Team 시안 이미지 꼴 = 5MB 안 PNG · JPEG · WEBP 는 그대로 · 넘으면 JPEG 사본', async () => {
    const small = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#f60' } }).png().toBuffer();
    expect(await fitTeamImage(small, 'image/png')).toEqual({ buffer: small, mime: 'image/png' });
    const raw = Buffer.alloc(1800 * 1800 * 3);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24;
    const big = await sharp(raw, { raw: { width: 1800, height: 1800, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
    expect(big.length).toBeGreaterThan(TEAM_IMAGE_MAX_BYTES);
    const fit = await fitTeamImage(big, 'image/png');
    expect(fit?.mime).toBe('image/jpeg');
    expect(fit!.buffer.length).toBeLessThanOrEqual(TEAM_IMAGE_MAX_BYTES);
  });
  it('포스터 그림 몸 = 저장 주소(MMS 변환본 포함) → 임시 → 옮긴 영구(같은 임시 id 이름) 순 · 없으면 null', async () => {
    afterAll(() => fs.rmSync(STUDIO_TMP, { recursive: true, force: true }));
    const co = 'c2900000-0000-4000-8000-0000000000f1';
    const png = (c: string) => sharp({ create: { width: 4, height: 4, channels: 3, background: c } }).png().toBuffer();
    const [saved, temp, moved] = await Promise.all([png('#f00'), png('#0f0'), png('#00f')]);
    const tempId = writeTempBuffer(co, temp, { ext: 'png', mime: 'image/png', kind: 'generated' } as any);
    fs.mkdirSync(path.join(STUDIO_TMP, 'inapp', co), { recursive: true });
    fs.writeFileSync(path.join(STUDIO_TMP, 'inapp', co, 'mms-x.png'), saved);
    // 저장 주소가 있으면 그 몸(임시가 남아 있어도)
    expect((await posterBody(co, { url: `/api/cdp/inapp/image/${co}/mms-x.png`, tempId }))?.buffer.equals(saved)).toBe(true);
    // 저장 못 한 장 = 임시
    expect((await posterBody(co, { url: null, tempId }))?.buffer.equals(temp)).toBe(true);
    // 임시가 옮겨진 뒤(저장 응답을 잃음) = 같은 임시 id 이름의 영구
    const moveId = 'c2900000-0000-4000-8000-0000000000f2';
    fs.writeFileSync(path.join(STUDIO_TMP, 'inapp', co, studioPermanentName(moveId, 'png', false)), moved);
    expect((await posterBody(co, { url: null, tempId: moveId }))?.buffer.equals(moved)).toBe(true);
    expect(await posterBody(co, { url: null, tempId: 'c2900000-0000-4000-8000-0000000000f3' })).toBeNull();
  });
  it('답 꼴 — running · unknown = 상태만 · failed = code · 사유 · credits', async () => {
    const base = { attempt_token: 't', company_id: 'c', kind: 'message', lease_until: '', result: null, error_code: null, error_text: null } as any;
    expect(await answerOf({ ...base, state: 'running', credits: '0' })).toEqual({ state: 'running' });
    expect(await answerOf({ ...base, state: 'unknown', credits: '2' })).toEqual({ state: 'unknown' });
    expect(await answerOf({ ...base, state: 'failed', credits: '3.00', error_code: 'X', error_text: '사유' })).toEqual({ state: 'failed', code: 'X', message: '사유', credits: 3 });
  });
});

describe('문(utils/team-produce.ts produceDoor · 설계서 §23-11)', () => {
  const u = { companyId: 'c2900000-0000-4000-8000-0000000000e1', userId: 'c2900000-0000-4000-8000-0000000000e2', loginId: 't-door', userType: 'company_user' as const };
  it('sns = 요금제 문 뒤 SNS 라우터의 ENV 문(SNS_COMPANY_IDS) · poster = 처리 함수 안(문 없음)', async () => {
    const prev = process.env.SNS_COMPANY_IDS;
    try {
      delete process.env.SNS_COMPANY_IDS;
      expect(await produceDoor(u, 'sns')).toEqual({ status: 403, code: 'SNS_NOT_OPENED', message: '아직 열리지 않은 기능이에요.' });
      process.env.SNS_COMPANY_IDS = u.companyId;
      expect(await produceDoor(u, 'sns')).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.SNS_COMPANY_IDS; else process.env.SNS_COMPANY_IDS = prev;
    }
    expect(await produceDoor(u, 'poster')).toBeNull();
  });
  it('견적 · 만들기 · 재료 사진이 문을 먼저 부른다 · 요금제 판정은 문 안에서만', () => {
    const tp = read('utils', 'team-produce.ts');
    const fnOf = (head: string) => tp.slice(tp.indexOf(head), tp.indexOf('\n}\n', tp.indexOf(head)));
    for (const head of ['async function runMessage(', 'async function runBuild(', 'async function runSns(', 'export async function produceQuote(', 'export async function produceAsset(']) {
      expect(fnOf(head), head).toMatch(/const door = await produceDoor\(user, (kind|'message'|'sns')\);\s+if \(door\)/);
    }
    expect(tp.match(/featureGate\(/g)).toHaveLength(2);   // 정의 + 문 안 한 번
    expect(fnOf('export async function produceDoor(')).toContain('await ensureEmailAccess(requestAs(user, {}), res)');
    expect(read('routes', 'email.ts')).toContain('export async function ensureEmailAccess(req: Request, res: Response, opts: { plan: boolean } = { plan: true })');
    // 만들기 문 = 같은 토큰이면 문(스위치 · 계정)보다 먼저 시도 줄로 답
    const br = read('routes', 'team-bridge.ts');
    const at = (s: string) => br.indexOf(s, br.indexOf("teamBridgeInternalRoutes.post('/v1/produce', "));
    // ★ §26-2 ⑤ 덧칸을 받을 계정 = 요청자(party.requester) · 순서 계약은 그대로
    expect(at('const prior = await priorAnswer(party.companyId, kind, token, party.requester);')).toBeGreaterThan(-1);
    expect(at('const prior = await priorAnswer(party.companyId, kind, token, party.requester);')).toBeLessThan(at('await produceAccount(party.companyId, party.requester);'));
  });
});

describe('계약 — 라우트 처리 함수 그대로 · 돈 코드 0', () => {
  it('라우트 처리 함수는 라우트 자리에 이름만 붙었다(몸 이동 0)', () => {
    expect(read('routes', 'image-studio.ts')).toContain("imageStudioRouter.post('/generate', studioHandlers.generate = async (req: any, res: Response) => {");
    expect(read('routes', 'image-studio.ts')).toContain("imageStudioRouter.post('/save', studioHandlers.save = async (req: any, res: Response) => {");
    expect(read('routes', 'image-studio.ts')).toContain("imageStudioRouter.post('/remove-bg', studioHandlers.removeBg = async (req: any, res: Response) => {");
    expect(read('routes', 'ai.ts')).toContain("router.post('/generate-message', requirePlanFeature('ai_messaging'), aiHandlers.generateMessage = async (req: Request, res: Response) => {");
    expect(read('routes', 'sns.ts')).toContain("router.post('/caption', snsHandlers.caption = async (req: Request, res: Response) => {");
    expect(read('routes', 'sns.ts')).toContain('snsHandlers.media = async (req: Request, res: Response) => {');
    expect(read('routes', 'dm.ts')).toContain("dmRouter.post('/ai/one-shot-generate', singleFlight('dm-generate', dmHandlers.oneShotGenerate = async (req: any, res: any) => {");
    expect(read('routes', 'email.ts')).toContain("router.post('/ai/generate-sections', singleFlight('email-generate', emailHandlers.generateSections = async (req: Request, res: Response) => {");
    expect(read('routes', 'event-campaigns.ts')).toContain("eventCampaignRouter.post('/materials/quote', eventCampaignHandlers.materialsQuote = async (req: any, res: Response) => {");
  });
  it('다리 CT 는 엔진을 그 처리 함수로만 부르고 돈을 직접 쓰지 않는다 · 차감의 행위자 = 그 계정', () => {
    const tp = read('utils', 'team-produce.ts');
    for (const h of ['studioHandlers.generate', 'studioHandlers.save', 'studioHandlers.removeBg', 'aiHandlers.generateMessage', 'snsHandlers.caption', 'snsHandlers.media', 'dmHandlers.oneShotGenerate', 'emailHandlers.generateSections', 'eventCampaignHandlers.materialsQuote']) expect(tp).toContain(h);
    expect(tp).not.toMatch(/deductCredit|settleCredit|settleOrUndo|checkCredit|INSERT INTO ai_credit|generatePoster\(|generateMessages\(|generateFromBuildMaterials\(|generateSnsCaption\(/);
    expect(tp).toMatch(/requestContext\.run\(store, \(\) => engine\(kind, user, token, input\)\)/);
    expect(tp).toMatch(/const store: RequestContext = \{ userId: user\.userId, companyId: user\.companyId, userType: user\.userType, creditUsed: 0 \};/);
  });
  it('포스터 장 시도 키 = {토큰}-{i} = 스튜디오 시도 토큰 꼴을 지난다(`:` 는 걸린다)', () => {
    const tp = read('utils', 'team-produce.ts');
    expect(tp).toContain('attemptToken: `${token}-${i}`,');
    expect(isValidAttemptToken('c2900000-0000-4000-8000-000000000001-2')).toBe(true);
    expect(isValidAttemptToken('c2900000-0000-4000-8000-000000000001:2')).toBe(false);
  });
  it('끝 기록 = 이 holder · running · unknown 에서만 · lease 지남 = unknown 으로만(엔진 0)', () => {
    const tp = read('utils', 'team-produce.ts');
    expect(tp).toMatch(/WHERE attempt_token = \$1 AND holder = \$2 AND state IN \('running', 'unknown'\)/);
    expect(tp).toMatch(/SET state = 'unknown', updated_at = now\(\) WHERE attempt_token = \$1 AND state = 'running' AND lease_until < now\(\)/);
    // 첫 답도 시도 줄에서 꾸린다(엔진 값으로 따로 꾸리지 않음 = 첫 답 · 다시 답이 늘 같다)
    expect(tp).toMatch(/const row = await readAttempt\(token\);\s+if \(!row\) return \{ state: 'unknown' \};\s+const answer = await answerOf\(row, user\.userId\);/);
  });
});
