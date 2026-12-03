/**
 * ★ 2026-11-29 CT: 라우트 처리 함수를 라우트 밖에서 같은 몸 그대로 부를 때의 요청 · 응답 꼴(Team 한줄로 다리 만들기 · 설계서 team-hanjullo docs/design.md §23-3).
 *
 * 라우트 몸을 다른 파일로 옮기지 않는다 — 라우트가 등록하는 처리 함수에 이름을 붙여 내보내고(예: studioHandlers.generate),
 * 다리는 그 함수를 이 꼴의 요청 · 응답으로 부른다. 그래서 다리와 화면이 지나는 판정 · 차감 · 오류 꼴이 글자 그대로 같다.
 * 처리 함수가 쓰는 응답 메서드 = status · json · setHeader 뿐(send · sendFile 을 쓰는 라우트는 이 꼴로 부르지 않는다).
 */

export interface CapturedReply {
  status: number;
  body: any;
}

/** 응답 꼴 — 처리 함수가 status().json() 으로 쓴 값을 그대로 담는다 */
export function captureReply(): { res: any; reply: CapturedReply } {
  const reply: CapturedReply = { status: 200, body: undefined };
  const res: any = {
    statusCode: 200,
    headersSent: false,
    locals: {},
    status(code: number) {
      reply.status = code;
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      reply.body = body;
      res.headersSent = true;
      return res;
    },
    setHeader() {
      return res;
    },
  };
  return { res, reply };
}

/** 다리가 부르는 사용자(로그인 토큰과 같은 꼴 · userType = 토큰 어휘 company_admin · company_user) */
export interface BridgeUser {
  companyId: string;
  userId: string;
  loginId: string;
  userType: 'company_admin' | 'company_user';
}

/** 요청 꼴 — 처리 함수가 읽는 칸(user · body · ip · headers · query · params)만 */
export function requestAs(user: BridgeUser, body: unknown): any {
  return { user, body: body ?? {}, ip: '127.0.0.1', headers: {}, query: {}, params: {}, get: () => undefined };
}

type Step = (req: any, res: any, next: (err?: unknown) => void) => unknown;

/**
 * ★ 2026-12-03 라우트가 등록한 미들웨어 · 처리 함수 줄을 express 와 같은 차례로 지난다(Team 다리 비용 · 발신번호 · 설계서 team-hanjullo §25-5 H3 · H4).
 *   한 칸 = next() 면 다음 칸 · 응답을 쓰거나(json) 처리 함수가 끝나면 멈춤 · next(err) · 던짐 = 그 오류를 던진다.
 *   multer 처럼 나중에 next 를 부르는 칸은 그 부름을 기다린다. 처리 함수가 응답 없이 끝나면 답 = 200 · 몸 없음(부른 쪽이 꼴 거절).
 */
export async function runChain(chain: Step[], req: any): Promise<CapturedReply> {
  const { res, reply } = captureReply();
  const json = res.json;
  let wrote: () => void = () => {};
  const written = new Promise<'done'>((resolve) => { wrote = () => resolve('done'); });
  res.json = (body: unknown) => {
    json.call(res, body);
    wrote();
    return res;
  };
  for (const step of chain) {
    const how = await new Promise<'next' | 'done'>((resolve, reject) => {
      written.then(resolve);
      try {
        const r = step(req, res, (err?: unknown) => (err ? reject(err) : resolve('next')));
        if (r && typeof (r as Promise<unknown>).then === 'function') (r as Promise<unknown>).then(() => resolve('done'), reject);
      } catch (e) {
        reject(e);
      }
    });
    if (how === 'done' || res.headersSent) break;
  }
  return reply;
}
