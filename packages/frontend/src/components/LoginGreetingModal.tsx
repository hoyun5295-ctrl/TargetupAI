/**
 * LoginGreetingModal — 로그인 화면 연말 · 신년 인사 창 (★2026-12-31 Harold · 시안 = docs/mockups/2026-12-31-new-year-popup)
 *
 * 생각 하나 = 한줄로의 밑줄(「한줄로_」)이 그해 글자의 한 획이 된다: 2026 午 → 2027 未. 주황 획은 두 창에서 같은 자리.
 * 뜨는 기간 · 숨김 규칙 = `constants/loginGreeting.ts`. 글의 기능 설명 = `plan-feature-intros.ts` 의 사실과 대조했다(1231 Codex).
 */
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { hideLoginGreetingToday, type LoginGreeting } from '../constants/loginGreeting';

/** 한자는 프리텐다드에 없어 PC 마다 다르게 보인다 → Noto Sans KR(SIL OFL) 굵기 800 의 윤곽선을 그대로 넣는다 */
const HANJA: Record<string, string> = {
  '丙': 'M61 795L936 795L936 665L61 665ZM88 555L828 555L828 430L221 430L221 -90L88 -90ZM782 555L916 555L916 60Q916 10 903 -19Q890 -49 854 -65Q819 -79 770 -83Q720 -87 652 -87Q649 -57 636 -19Q623 18 609 44Q637 42 667 42Q697 41 722 42Q747 42 756 42Q770 42 776 47Q782 51 782 63ZM444 305L527 397Q569 370 618 336Q667 302 712 268Q757 233 785 204L694 99Q668 129 625 166Q582 202 534 239Q486 276 444 305ZM425 698L570 698L570 524Q570 471 559 412Q547 353 519 293Q491 233 440 178Q388 122 305 76Q295 92 278 111Q260 130 241 149Q221 168 204 180Q280 216 325 260Q369 303 391 350Q412 397 419 443Q425 488 425 526Z',
  '午': 'M228 857L370 823Q346 747 312 674Q278 600 239 537Q199 473 158 426Q144 438 121 454Q98 469 74 484Q50 498 32 507Q74 547 112 604Q149 660 179 725Q208 790 228 857ZM265 730L875 730L875 599L199 599ZM47 404L954 404L954 270L47 270ZM432 671L570 671L570 -92L432 -92Z',
  '丁': 'M52 781L949 781L949 642L52 642ZM451 720L610 720L610 91Q610 26 593 -8Q575 -42 531 -59Q487 -77 424 -82Q361 -87 282 -87Q278 -64 268 -35Q257 -7 244 22Q230 50 217 70Q256 68 297 67Q337 66 370 66Q402 65 416 65Q435 66 443 72Q451 78 451 94Z',
  '未': 'M52 459L953 459L953 327L52 327ZM128 706L878 706L878 574L128 574ZM429 852L570 852L570 -92L429 -92ZM407 381L522 334Q486 274 440 218Q394 162 342 113Q289 63 232 22Q174 -20 114 -52Q103 -35 87 -13Q70 8 51 29Q32 49 17 63Q75 88 132 123Q188 158 240 200Q291 241 334 288Q377 334 407 381ZM592 380Q622 332 665 287Q708 241 759 199Q810 156 866 122Q922 87 979 62Q964 49 946 29Q927 8 910 -13Q893 -35 882 -54Q824 -22 768 20Q711 62 659 112Q607 162 562 219Q517 275 481 334Z',
  '年': 'M240 856L376 822Q350 748 314 677Q277 605 235 544Q192 482 148 437Q135 449 114 466Q93 483 72 499Q50 515 34 524Q78 563 118 616Q157 668 188 730Q219 792 240 856ZM272 745L905 745L905 617L208 617ZM195 506L882 506L882 383L328 383L328 180L195 180ZM38 245L962 245L962 117L38 117ZM487 679L624 679L624 -92L487 -92Z',
};

function Hanja({ text }: { text: string }) {
  return (
    <span className="lgm-hj" role="img" aria-label={text}>
      {[...text].map((c) => (
        <svg key={c} viewBox="0 -880 1000 1000" aria-hidden="true"><path transform="scale(1 -1)" d={HANJA[c]} /></svg>
      ))}
    </span>
  );
}

const TEXT: Record<LoginGreeting, {
  year: string; name: string; hanja: string; artLabel: string; strokes: Array<{ d: string; w: number }>;
  title: [string, string]; hello: string; listTitle: string; rows: Array<[string, string]>; close: string; sign: string;
}> = {
  end: {
    year: '2026', name: '병오년', hanja: '丙午年', artLabel: '2026년 병오년의 글자 午',
    strokes: [{ d: 'M102 62 Q 92 108 58 146', w: 25 }, { d: 'M84 104 H 238', w: 24 }, { d: 'M152 104 V 342', w: 26 }],
    title: ['한 해,', '고생 많으셨습니다'],
    hello: '붉은 말의 해, 2026년이 저물어 갑니다. 쉼 없이 달려오신 한 해 동안 한줄로와 함께해 주셔서 진심으로 감사합니다. 보내 주신 믿음 덕분에 한줄로도 한 걸음씩 나아갈 수 있었습니다.',
    listTitle: '올해 한줄로에 새로 생긴 기능입니다',
    rows: [
      ['여정 자동화, 자동 마케팅', '가입과 구매에 맞춰, 또는 정한 일정대로 알아서 보냅니다'],
      ['이미지, 영상, 음원 스튜디오', '포스터와 15초 광고 영상, 광고 음악을 바로 만듭니다'],
      ['모바일 DM, 이메일, 행사 페이지', '모바일 페이지와 메일, 자사몰 행사 화면을 손쉽게 꾸밉니다'],
      ['마케팅 플래너', '한 달 행사를 담고 승인하면 예정일에 맞춰 나갑니다'],
      ['자사몰 연동, 성과리포트', '주문과 회원이 자동으로 모이고 성과가 한눈에 보입니다'],
    ],
    close: '하나하나 손으로 챙기시던 일은 줄고, 고객을 생각하는 시간은 늘어나기를 바라며 만들었습니다. 아직 써 보지 못한 기능이 있다면 내년에는 꼭 한번 경험해 보시길 바랍니다.',
    sign: '따뜻하고 편안한 연말 보내세요.',
  },
  new: {
    year: '2027', name: '정미년', hanja: '丁未年', artLabel: '2027년 정미년의 글자 未',
    strokes: [{ d: 'M86 104 H 218', w: 24 }, { d: 'M152 34 V 342', w: 26 }, { d: 'M144 200 Q 108 262 36 304', w: 25 }, { d: 'M160 200 Q 196 262 268 304', w: 25 }],
    title: ['새해,', '복 많이 받으세요'],
    hello: '붉은 양의 해, 2027년이 밝았습니다. 지난 한 해 한줄로에 보내 주신 믿음에 깊이 감사드립니다. 새해에는 뜻하신 일마다 좋은 결실을 맺으시고, 늘 건강하시기를 바랍니다.',
    listTitle: '새해에는 한줄로가 이런 일을 덜어 드리겠습니다',
    rows: [
      ['보낼 때를 챙기는 일', '여정 자동화와 자동 마케팅이 때와 일정에 맞춰 보냅니다'],
      ['포스터, 영상, 음악 만드는 일', '이미지, 영상, 음원 스튜디오에서 바로 만드실 수 있습니다'],
      ['고객이 볼 화면을 꾸미는 일', '모바일 DM, 이메일, 행사 페이지로 손쉽게 꾸미실 수 있습니다'],
      ['한 달 행사를 준비하는 일', '마케팅 플래너에 담고 승인하면 예정일에 맞춰 나갑니다'],
      ['고객과 성과를 살피는 일', '자사몰 연동과 성과리포트가 모아서 한눈에 보여 드립니다'],
    ],
    close: '마케팅은 한 줄로 맡기시고, 고객과 더 가까워지는 한 해를 만들어 보세요. 아직 써 보지 못한 기능도 새해에는 꼭 한번 경험해 보시길 바랍니다.',
    sign: '2027년에도 늘 곁에서 돕겠습니다.',
  },
};

const CSS = `
.lgm-back { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(12,14,18,.62); }
.lgm { position: relative; display: grid; grid-template-columns: 330px 1fr; grid-template-rows: minmax(0, 1fr); width: 100%; max-width: 980px; max-height: 100%; overflow: hidden; border-radius: 6px; background: #fff; color: #111; word-break: keep-all; box-shadow: 0 40px 90px -24px rgba(0,0,0,.6); }
.lgm-art { display: flex; flex-direction: column; justify-content: space-between; padding: 30px 30px 28px; }
.lgm-end .lgm-art { background: #111; color: #fff; }
.lgm-new .lgm-art { border-right: 1px solid #E7E7EA; }
.lgm-year { font-size: 62px; font-weight: 800; line-height: .9; letter-spacing: -.045em; }
.lgm-name { margin-top: 12px; font-size: 16px; font-weight: 600; line-height: 1.5; letter-spacing: -.01em; }
.lgm-char { display: block; width: 100%; height: auto; margin: 6px 0; overflow: visible; fill: none; stroke: currentColor; }
.lgm-one { stroke: #FF5A1F; }
.lgm-mark { display: flex; align-items: flex-end; gap: 5px; }
.lgm-mark img { width: auto; height: 19px; }
.lgm-end .lgm-mark img { filter: brightness(0) invert(1); }
.lgm-mark i { width: 34px; height: 3px; background: #FF5A1F; }
.lgm-letter { display: flex; flex-direction: column; min-height: 0; }
.lgm-body { min-height: 0; overflow-y: auto; padding: 38px 44px 22px; }
.lgm-body h2 { font-size: 34px; font-weight: 800; line-height: 1.24; letter-spacing: -.04em; }
.lgm-body p { margin-top: 15px; font-size: 15.5px; line-height: 1.72; letter-spacing: -.012em; color: #2b2b30; }
.lgm-body h3 { margin-top: 23px; padding-top: 19px; border-top: 2px solid #111; font-size: 16px; font-weight: 700; line-height: 1.3; letter-spacing: -.02em; }
.lgm-body dl { margin-top: 5px; }
.lgm-body dl div { display: grid; grid-template-columns: 196px 1fr; gap: 18px; align-items: baseline; padding: 9px 0; border-bottom: 1px solid #E7E7EA; }
.lgm-body dt { font-size: 14.5px; font-weight: 700; line-height: 1.5; letter-spacing: -.02em; }
.lgm-body dd { font-size: 14.5px; line-height: 1.5; letter-spacing: -.015em; color: #5B5B62; }
.lgm-body .lgm-sign { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 16px; font-weight: 700; color: #111; }
.lgm-hj { white-space: nowrap; letter-spacing: 0; }
.lgm-hj svg { display: inline-block; width: .94em; height: .94em; vertical-align: -.1em; fill: currentColor; }
.lgm-x { position: absolute; top: 14px; right: 14px; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 4px; color: #5B5B62; }
.lgm-x:hover { color: #111; background: #F3F3F4; }
.lgm-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 13px 44px 16px; border-top: 1px solid #E7E7EA; }
.lgm-hide { padding: 11px 0; font-size: 14px; font-weight: 500; color: #5B5B62; text-underline-offset: 4px; }
.lgm-hide:hover { color: #111; text-decoration: underline; }
.lgm-ok { padding: 12px 30px; border-radius: 4px; font-size: 15px; font-weight: 700; line-height: 1.4; color: #fff; background: #111; transition: background .15s; }
.lgm-ok:hover { background: #B53C0D; }
.lgm:focus { outline: none; }
.lgm button:focus-visible { outline: 3px solid #FF5A1F; outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) {
  .lgm { animation: lgmUp .45s cubic-bezier(.16,1,.3,1) both; }
  .lgm-char path { stroke-dasharray: 100; stroke-dashoffset: 100; animation: lgmDraw .45s cubic-bezier(.6,0,.2,1) forwards; }
  .lgm-char .lgm-one { animation: lgmDraw .7s .15s cubic-bezier(.7,0,.2,1) forwards; }
  @keyframes lgmDraw { to { stroke-dashoffset: 0; } }
  @keyframes lgmUp { from { opacity: 0; transform: translateY(14px); } }
}
@media (max-width: 860px) {
  .lgm-back { padding: 12px; }
  .lgm { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); }
  .lgm-art { flex-direction: row; align-items: center; padding: 18px 44px 18px 22px; }
  .lgm-new .lgm-art { border-right: 0; border-bottom: 1px solid #E7E7EA; }
  .lgm-char { width: 82px; margin: 0; }
  .lgm-year { font-size: 44px; }
  .lgm-name { margin-top: 8px; font-size: 14px; }
  .lgm-mark { display: none; }
  .lgm-x { top: 4px; right: 4px; width: 32px; height: 32px; }
  .lgm-end .lgm-x { color: #C9C9CE; }
  .lgm-end .lgm-x:hover { color: #fff; background: rgba(255,255,255,.14); }
  .lgm-body { padding: 22px 22px 16px; }
  .lgm-body h2 { font-size: 25px; }
  .lgm-body p { margin-top: 12px; font-size: 15px; line-height: 1.68; }
  .lgm-body dl div { grid-template-columns: 1fr; gap: 2px; }
  .lgm-foot { padding: 10px 22px 12px; }
}
`;

/**
 * takeFocus = 화면에 들어오자마자 뜰 때만 초점을 창으로 옮긴다(단추로 옮기면 테두리가 켜진 채 뜬다 · 창에서 Enter = 확인).
 * 열어 둔 화면에서 자정에 새로 뜰 때는 옮기지 않는다(인증번호를 치던 손을 뺏지 않는다). 떠 있던 창이 바뀔 때는 같은 창이라 초점이 그대로다.
 */
export default function LoginGreetingModal({ kind, takeFocus, onClose }: { kind: LoginGreeting; takeFocus: boolean; onClose: () => void }) {
  const winRef = useRef<HTMLElement>(null);
  const t = TEXT[kind];

  useEffect(() => {
    if (takeFocus) winRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && e.target === winRef.current)) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const hideToday = () => {
    hideLoginGreetingToday(kind);
    onClose();
  };

  return (
    <div className="lgm-back" role="presentation">
      <style>{CSS}</style>
      <section ref={winRef} tabIndex={-1} className={`lgm lgm-${kind}`} role="dialog" aria-modal="true" aria-labelledby="lgm-title">
        <div className="lgm-art">
          <div>
            <div className="lgm-year">{t.year}</div>
            <div className="lgm-name">{t.name} <Hanja text={t.hanja} /></div>
          </div>
          <svg key={kind} className="lgm-char" viewBox="0 0 304 360" role="img" aria-label={t.artLabel}>
            {t.strokes.map((s, i) => (
              <path key={s.d} pathLength={100} strokeWidth={s.w} d={s.d} style={{ animationDelay: `${0.8 + i * 0.15}s` }} />
            ))}
            <path className="lgm-one" pathLength={100} strokeWidth={24} d="M14 190 H 290" />
          </svg>
          <div className="lgm-mark"><img src="/brand/wordmark.png" alt="한줄로" /><i /></div>
        </div>

        <div className="lgm-letter">
          <div className="lgm-body">
            <h2 id="lgm-title">{t.name}(<Hanja text={t.hanja} />) {t.title[0]}<br />{t.title[1]}</h2>
            <p>{t.hello}</p>
            <h3>{t.listTitle}</h3>
            <dl>
              {t.rows.map(([name, what]) => <div key={name}><dt>{name}</dt><dd>{what}</dd></div>)}
            </dl>
            <p>{t.close}</p>
            <p className="lgm-sign"><span>{t.sign}</span><span>한줄로 임직원 드림</span></p>
          </div>
          <div className="lgm-foot">
            <button type="button" className="lgm-hide" onClick={hideToday}>오늘 하루 보지 않기</button>
            <button type="button" className="lgm-ok" onClick={onClose}>확인</button>
          </div>
        </div>

        <button type="button" className="lgm-x" aria-label="닫기" onClick={onClose}><X size={20} strokeWidth={1.8} /></button>
      </section>
    </div>
  );
}
