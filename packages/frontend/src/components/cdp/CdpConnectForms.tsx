/**
 * components/cdp/CdpConnectForms.tsx — 몰별 연결 폼 (★2026-08-10 Phase 5-3)
 *
 * `CdpSettingsPage`에 있던 네이버·메이크샵·아임웹·고도몰 연결 폼의 **마크업**을 그대로 옮긴 것이다.
 *
 * ⛔ 분해 규약
 *   - **동작을 바꾸지 않는다.** 입력 상태와 연결·해제 핸들러는 페이지에 그대로 두고 props로 받는다.
 *     상태를 여기로 내리면 모달을 닫았다 열 때 입력값이 사라져 **리팩터가 동작을 바꾸는 일**이 된다.
 *   - **헬퍼를 새로 쓰지 않는다.** 옮길 때는 원본을 복사한다. 기억으로 다시 쓰면 테두리·글자 크기가
 *     조용히 달라지고 tsc도 테스트도 못 잡는다(1차에서 실제로 겪었다).
 *   - 설치 스크립트는 `cdp-sdk-script` CT가 만든다 — 버전 문자열을 여기 적지 않는다.
 */

import {
  Check, Loader2, Link2, Unlink, Eye, EyeOff, Code2, Copy,
  ShoppingCart, Palette, LayoutTemplate, Server, Boxes, Store, ChevronUp, ChevronDown, ExternalLink,
  Blocks, RefreshCw, AlertCircle, X, FileText, KeyRound,
} from 'lucide-react';
import { GuideStep } from './CdpFormPrimitives';
import { buildSdkScriptTag } from '../../utils/cdp-sdk-script';
// ★ 2026-09-14 W4 우커머스 — 개발자 전달 문안·워드프레스 조각은 CT 가 만든다(폼은 그리기만)
import { buildWooDeveloperText, buildWooBodyAttrsSnippet, WOO_WEBHOOK_TOPICS, WOO_TOPIC_LABEL } from '../../utils/woocommerce-guide';
import { CAUSE_SENTENCE, UNKNOWN_PROBLEM_SENTENCE, type IntegrationProblem } from '../../utils/integration-cause';

// ════════════════════════════════════════════════════════════════════
// 상태 타입 — 각 provider `/status` 응답
// ════════════════════════════════════════════════════════════════════

export interface NaverCommerceStatus {
  connected: boolean;
  store_id?: string;
  status?: string;
  token_expires_at?: string;
  scope?: string;
}

export interface MakeshopStatus {
  connected: boolean;
  shop_uid?: string;
  status?: string;
}

export interface ImwebStatus {
  connected: boolean;
  site_code?: string;
  status?: string;
  token_expires_at?: string;
  scope?: string;
}

export interface GodoStatus {
  connected: boolean;
  status?: string;
  connectedAt?: string | null;
  /** ★2026-08-10 주기 수집 관측값 — 마지막 성공 시각 / 마지막 실패 사유(있으면 조치 필요). */
  lastSyncedAt?: string | null;
  syncError?: { message: string; code: string; at: string | null } | null;
  /** ★1028 K7 서버 분류(없으면 null) */
  problem?: IntegrationProblem | null;
}

// ★ 2026-07-06 네이버 커머스 = client_credentials — scope/Redirect URI 개념 없음. 앱에 서버 IP 등록 + "주문 판매자" API 그룹 필요.
//   ★ 보안: 서버 egress IP는 코드/화면 비노출 — 실제 연동 업체만 담당자에게 개별 안내(공개 시 전 고객사가 우리 IP 인지 = 공격 표면).
const NAVER_REQUIRED_API_GROUPS = ['주문 판매자'];
// ★ 2026-07-06 메이크샵 = client_credentials(자격 입력) — 파트너센터 App에 회원·주문 Read 권한 필요. IP 등록 불요(실측).
const MAKESHOP_REQUIRED_PERMISSIONS = ['회원 (Read)', '주문 (Read)'];

const NOT_ADMIN_NOTE = <div className="text-[11px] text-slate-500 text-center">연동은 회사 관리자만 가능합니다.</div>;

// ════════════════════════════════════════════════════════════════════
// 카페24 — OAuth (한줄로 공식 앱 기본 + 자체앱 BYO 고급)
// ════════════════════════════════════════════════════════════════════

export interface Cafe24Status {
  connected: boolean;
  mall_id?: string;
  status?: string;
  token_expires_at?: string;
  scope?: string;
  /** ★ 2026-12-05 C178 — 카페24 개인정보 권한(가입 알림 · 광고 문자 동의 · 관심상품 회원) */
  privacy?: boolean;
  /** ★ 2026-12-05 C178 — 기존 회원 가져오기 진행(시작 전 = null) */
  member_import?: { imported: number; finished: boolean } | null;
}

// 고객 self-app에 등록하는 한줄로 고정 콜백 (백엔드 CAFE24_CALLBACK_REDIRECT 기본값과 동일)
const CAFE24_CALLBACK_URL = 'https://app.hanjul.ai/api/cafe24/oauth/callback';
// 고객 self-app에 필요한 권한 (백엔드 DEFAULT_SCOPE와 동일)
const CAFE24_REQUIRED_SCOPES = ['mall.read_customer', 'mall.read_order', 'mall.read_product', 'mall.read_application'];

export interface CdpCafe24ConnectFormProps {
  status: Cafe24Status | null;
  isAdmin: boolean;
  connecting: boolean;
  mallId: string;
  onMallIdChange: (v: string) => void;
  showByo: boolean;
  onToggleByo: () => void;
  clientId: string;
  onClientIdChange: (v: string) => void;
  clientSecret: string;
  onClientSecretChange: (v: string) => void;
  showSecret: boolean;
  onToggleSecret: () => void;
  /** 기본 흐름 — 한줄로 공식 앱(mall_id만) */
  onConnectOfficial: () => void;
  /** 고급 — 자체앱 자격 저장 후 연결 */
  onConnectByo: () => void;
  onDisconnect: () => void;
  onCopy: (text: string, label: string) => void;
}

export function CdpCafe24ConnectForm(p: CdpCafe24ConnectFormProps) {
  return (
    <div id="section-cafe24" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex items-center gap-2 mb-4">
        <Store className="w-5 h-5 text-amber-700" />
        <h2 className="text-base font-bold text-slate-900">카페24 연동</h2>
        <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">OAuth · 코딩 0건</span>
      </div>

      {p.status?.connected ? (
        <div className="space-y-3">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 flex items-start gap-3">
            <Check className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
            <div className="flex-1">
              <div className="text-sm font-medium text-emerald-900">{p.status.mall_id} 카페24 연동됨</div>
              <div className="text-xs text-emerald-700 mt-1">
                status: {p.status.status} · 토큰 만료: {p.status.token_expires_at ? new Date(p.status.token_expires_at).toLocaleString('ko-KR') : '-'}
              </div>
              {/* ★ 2026-12-05 C178 §5-9 — 개인정보 권한이 열어 주는 것 · 기존 회원 가져오기 진행 */}
              <div className="text-xs text-emerald-800 mt-2">
                {!p.status.privacy
                  ? '가입 알림 · 광고 문자 동의는 카페24 개인정보 권한 승인 뒤 열려요'
                  : !p.status.member_import
                    ? '기존 회원 가져오기를 곧 시작해요'
                    : p.status.member_import.finished
                      ? `기존 회원 ${p.status.member_import.imported.toLocaleString('ko-KR')}명을 가져왔어요`
                      : `기존 회원을 가져오는 중이에요 · ${p.status.member_import.imported.toLocaleString('ko-KR')}명`}
              </div>
            </div>
          </div>
          {p.isAdmin && (
            <button onClick={p.onDisconnect} className="px-4 py-2 bg-rose-100 border border-rose-300 hover:bg-rose-100 text-rose-800 text-sm font-medium rounded-lg flex items-center gap-2">
              <Unlink className="w-4 h-4" /> 연동 해제
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* 기본 흐름 — 한줄로 공식 앱 (mall_id만 입력, 2026-07-03) */}
          <div className="bg-violet-50 border border-violet-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-violet-900 mb-1">쇼핑몰 ID만 입력하면 연결됩니다</div>
            <div className="text-[11px] text-slate-500">한줄로 공식 카페24 앱으로 연결됩니다. 새 창에서 카페24 로그인과 권한 동의만 하면 돼요.</div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">쇼핑몰 ID (mall_id)</label>
            <input
              type="text"
              value={p.mallId}
              onChange={(e) => p.onMallIdChange(e.target.value)}
              placeholder="예: hanjullo-test"
              className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-300"
            />
            <div className="text-[11px] text-slate-400 mt-1">쇼핑몰 주소가 <span className="font-mono">hanjullo-test.cafe24.com</span>이면 → <span className="font-mono">hanjullo-test</span></div>
          </div>

          <button onClick={p.onConnectOfficial} disabled={p.connecting || !p.isAdmin || !p.mallId.trim()} className="w-full px-4 py-2.5 bg-amber-100 hover:bg-amber-200 text-amber-900 text-sm font-medium rounded-lg disabled:opacity-40 flex items-center justify-center gap-2">
            {p.connecting ? <><Loader2 className="w-4 h-4 animate-spin" /> 연결 준비 중...</> : <><Link2 className="w-4 h-4" /> 카페24 연결</>}
          </button>
          {!p.isAdmin && NOT_ADMIN_NOTE}

          {/* 고급 — 자체앱(직접 발급 키)으로 연결 (접이식) */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button onClick={p.onToggleByo} className="w-full px-4 py-2.5 flex items-center justify-between text-[11px] text-slate-500 hover:bg-white">
              <span>자체앱(직접 발급한 키)으로 연결 (고급)</span>
              {p.showByo ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {p.showByo && (
              <div className="p-4 pt-2 space-y-4 border-t border-slate-200">
                <div className="bg-violet-50 border border-violet-200 rounded-xl p-4 space-y-3">
                  <div className="text-xs font-semibold text-violet-900">자체앱 연결 · 4단계</div>
                  <GuideStep n={1}>
                    <a href="https://developers.cafe24.com" target="_blank" rel="noreferrer" className="text-violet-800 underline inline-flex items-center gap-1">카페24 개발자센터<ExternalLink className="w-3 h-3" /></a>에서 "앱 만들기"(자체앱)를 생성합니다.
                  </GuideStep>
                  <GuideStep n={2}>
                    앱의 <strong className="text-slate-800">Redirect URI</strong>에 아래 주소를 그대로 등록합니다.
                    <div className="flex items-center gap-2 bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 mt-1.5">
                      <code className="flex-1 text-[11px] text-emerald-800 font-mono break-all">{CAFE24_CALLBACK_URL}</code>
                      <button onClick={() => p.onCopy(CAFE24_CALLBACK_URL, 'Redirect URI')} className="shrink-0 p-1.5 rounded-md bg-white hover:bg-slate-100 text-slate-500" title="복사"><Copy className="w-3.5 h-3.5" /></button>
                    </div>
                  </GuideStep>
                  <GuideStep n={3}>
                    다음 권한(scope)을 모두 선택합니다.
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {CAFE24_REQUIRED_SCOPES.map((s) => <span key={s} className="text-[10px] font-mono bg-white border border-slate-200 text-slate-500 px-2 py-0.5 rounded-full">{s}</span>)}
                    </div>
                  </GuideStep>
                  <GuideStep n={4}>
                    발급된 <strong className="text-slate-800">Client ID·Secret</strong>을 아래에 입력합니다.
                  </GuideStep>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Client ID</label>
                    <input
                      type="text"
                      value={p.clientId}
                      onChange={(e) => p.onClientIdChange(e.target.value)}
                      placeholder="자체앱 Client ID"
                      className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-300 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Client Secret</label>
                    <div className="relative">
                      <input
                        type={p.showSecret ? 'text' : 'password'}
                        value={p.clientSecret}
                        onChange={(e) => p.onClientSecretChange(e.target.value)}
                        placeholder="자체앱 Client Secret"
                        className="w-full px-3 py-2 pr-10 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-300 font-mono"
                      />
                      <button type="button" onClick={p.onToggleSecret} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600" title={p.showSecret ? '숨기기' : '보기'}>
                        {p.showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <button onClick={p.onConnectByo} disabled={p.connecting || !p.isAdmin || !p.mallId.trim() || !p.clientId.trim() || !p.clientSecret.trim()} className="w-full px-4 py-2.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-sm font-medium rounded-lg disabled:opacity-40 flex items-center justify-center gap-2">
                  {p.connecting ? <><Loader2 className="w-4 h-4 animate-spin" /> 연결 준비 중...</> : <><Link2 className="w-4 h-4" /> 자체앱 키 저장하고 연결</>}
                </button>
                <div className="text-[10px] text-slate-400 italic">Client Secret은 한줄로 서버에 안전 보관되며 화면에 다시 표시되지 않습니다. 쇼핑몰 ID는 위 입력칸을 함께 사용합니다.</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════
// 네이버 스마트스토어 — 커머스 API 자격 입력형
// ════════════════════════════════════════════════════════════════════

export interface CdpNaverConnectFormProps {
  status: NaverCommerceStatus | null;
  isAdmin: boolean;
  connecting: boolean;
  previewing: boolean;
  storeId: string;
  onStoreIdChange: (v: string) => void;
  clientId: string;
  onClientIdChange: (v: string) => void;
  clientSecret: string;
  onClientSecretChange: (v: string) => void;
  showSecret: boolean;
  onToggleSecret: () => void;
  onConnect: () => void;
  onPreview: () => void;
  onDisconnect: () => void;
}

export function CdpNaverConnectForm(p: CdpNaverConnectFormProps) {
  return (
    <div id="section-naver" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex items-center gap-2 mb-4">
        <ShoppingCart className="w-5 h-5 text-emerald-700" />
        <h2 className="text-base font-bold text-slate-900">네이버 스마트스토어 연동</h2>
        <span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium">커머스 API</span>
      </div>

      {/* ★ 2026-07-06 인앱 미지원 명확 안내 — 스마트스토어는 스토어 페이지에 스크립트 설치 불가(폐쇄형) */}
      <div className="mb-4 bg-amber-50 border border-amber-200 rounded-lg p-3 text-[11px] text-amber-800 leading-relaxed">
        네이버 스마트스토어는 <strong className="text-slate-800">주문·구매고객 데이터 동기화만</strong> 지원됩니다. 스마트스토어 페이지에는 스크립트를 설치할 수 없어 <strong className="text-slate-800">인앱 메시지(웹 팝업) 표시는 지원되지 않습니다.</strong> 인앱 메시지는 카페24·고도몰·메이크샵·아임웹·자체 쇼핑몰에서 이용할 수 있습니다.
      </div>

      {p.status?.connected ? (
        <div className="space-y-3">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 flex items-start gap-3">
            <Check className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
            <div className="flex-1">
              <div className="text-sm font-medium text-emerald-900">{p.status.store_id} 네이버 스마트스토어 연동됨</div>
              {/* ★ 2026-07-06 토큰 만료 시각 노출 제거 — client_credentials는 자동 재발급이라 만료 시각이 불안만 유발(Harold 지적) */}
              <div className="text-xs text-emerald-700 mt-1">연동 유지 중 · 토큰 자동 갱신</div>
            </div>
          </div>
          {p.isAdmin && (
            <div className="flex gap-2">
              <button onClick={p.onPreview} disabled={p.previewing} className="px-4 py-2 bg-emerald-100 border border-emerald-300 hover:bg-emerald-100 text-emerald-800 text-sm font-medium rounded-lg flex items-center gap-2 disabled:opacity-40">
                {p.previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />} 주문 데이터 확인 (24h)
              </button>
              <button onClick={p.onDisconnect} className="px-4 py-2 bg-rose-100 border border-rose-300 hover:bg-rose-100 text-rose-800 text-sm font-medium rounded-lg flex items-center gap-2">
                <Unlink className="w-4 h-4" /> 연동 해제
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
            ★ 네이버 정책상 휴대폰·이메일 등 개인정보 제공이 제한될 수 있어, 기존 고객과의 매칭률이 낮을 수 있습니다.
          </div>
          {/* 안내 — 애플리케이션 등록 4단계 (client_credentials — Redirect URI/scope 없음) */}
          <div className="bg-violet-50 border border-violet-200 rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-violet-900">애플리케이션 연결 · 4단계</div>
            <GuideStep n={1}>네이버 커머스 API센터에서 애플리케이션을 등록합니다.</GuideStep>
            <GuideStep n={2}>
              애플리케이션의 <strong className="text-slate-800">API 호출 IP</strong>에 한줄로 서버 IP를 등록합니다. (미등록 시 연동이 거부됩니다)
              <div className="bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 mt-1.5 text-[11px] text-slate-600 leading-relaxed">
                보안을 위해 등록할 IP는 <strong className="text-emerald-800">한줄로 AI · SDK 연동 담당자</strong>에게 문의해 개별 안내받으세요.
              </div>
            </GuideStep>
            <GuideStep n={3}>
              API 그룹에서 다음 그룹을 추가합니다.
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {NAVER_REQUIRED_API_GROUPS.map((s) => <span key={s} className="text-[10px] bg-white border border-slate-200 text-slate-500 px-2 py-0.5 rounded-full">{s}</span>)}
              </div>
            </GuideStep>
            <GuideStep n={4}>
              발급된 <strong className="text-slate-800">애플리케이션 ID·시크릿</strong>을 아래에 입력하고 연동하기를 누릅니다.
            </GuideStep>
          </div>

          {/* 입력 — store_id + Client ID + Secret */}
          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">store_id</label>
              <input
                type="text"
                value={p.storeId}
                onChange={(e) => p.onStoreIdChange(e.target.value)}
                placeholder="네이버 스마트스토어 store_id"
                className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-300"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Client ID</label>
              <input
                type="text"
                value={p.clientId}
                onChange={(e) => p.onClientIdChange(e.target.value)}
                placeholder="애플리케이션 Client ID"
                className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-300 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Client Secret</label>
              <div className="relative">
                <input
                  type={p.showSecret ? 'text' : 'password'}
                  value={p.clientSecret}
                  onChange={(e) => p.onClientSecretChange(e.target.value)}
                  placeholder="애플리케이션 Client Secret"
                  className="w-full px-3 py-2 pr-10 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-300 font-mono"
                />
                <button type="button" onClick={p.onToggleSecret} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600" title={p.showSecret ? '숨기기' : '보기'}>
                  {p.showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <button onClick={p.onConnect} disabled={p.connecting || !p.isAdmin || !p.storeId.trim() || !p.clientId.trim() || !p.clientSecret.trim()} className="w-full px-4 py-2.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-sm font-medium rounded-lg disabled:opacity-40 flex items-center justify-center gap-2">
            {p.connecting ? <><Loader2 className="w-4 h-4 animate-spin" /> 연동 확인 중...</> : <><Link2 className="w-4 h-4" /> 연동하기</>}
          </button>
          {!p.isAdmin && NOT_ADMIN_NOTE}
          <div className="text-[10px] text-slate-400 italic">Client Secret은 한줄로 서버에 안전 보관되며 화면에 다시 표시되지 않습니다.</div>
        </div>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════
// 메이크샵 — 커머스 API 자격 입력형
// ════════════════════════════════════════════════════════════════════

export interface CdpMakeshopConnectFormProps {
  status: MakeshopStatus | null;
  isAdmin: boolean;
  connecting: boolean;
  previewing: boolean;
  shopUid: string;
  onShopUidChange: (v: string) => void;
  clientId: string;
  onClientIdChange: (v: string) => void;
  clientSecret: string;
  onClientSecretChange: (v: string) => void;
  showSecret: boolean;
  onToggleSecret: () => void;
  onConnect: () => void;
  onPreview: () => void;
  onDisconnect: () => void;
  publicKey: string | null | undefined;
  onCopy: (text: string, label: string) => void;
}

export function CdpMakeshopConnectForm(p: CdpMakeshopConnectFormProps) {
  const makeshopHead = buildSdkScriptTag(p.publicKey);
  return (
    <div id="section-makeshop" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex items-center gap-2 mb-4">
        <Palette className="w-5 h-5 text-rose-700" />
        <h2 className="text-base font-bold text-slate-900">메이크샵 연동</h2>
        <span className="text-xs bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full font-medium">커머스 API</span>
      </div>

      {p.status?.connected ? (
        <div className="space-y-3">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 flex items-start gap-3">
            <Check className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
            <div className="flex-1">
              <div className="text-sm font-medium text-emerald-900">{p.status.shop_uid} 메이크샵 연동됨</div>
              <div className="text-xs text-emerald-700 mt-1">연동 유지 중 · 토큰 자동 갱신</div>
            </div>
          </div>
          {p.isAdmin && (
            <div className="flex gap-2">
              <button onClick={p.onPreview} disabled={p.previewing} className="px-4 py-2 bg-emerald-100 border border-emerald-300 hover:bg-emerald-100 text-emerald-800 text-sm font-medium rounded-lg flex items-center gap-2 disabled:opacity-40">
                {p.previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Boxes className="w-4 h-4" />} 회원·주문 데이터 확인
              </button>
              <button onClick={p.onDisconnect} className="px-4 py-2 bg-rose-100 border border-rose-300 hover:bg-rose-100 text-rose-800 text-sm font-medium rounded-lg flex items-center gap-2">
                <Unlink className="w-4 h-4" /> 연동 해제
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* 안내 — App 등록 3단계 */}
          <div className="bg-violet-50 border border-violet-200 rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-violet-900">App 연결 · 3단계</div>
            <GuideStep n={1}>메이크샵 파트너센터(partner.makeshop.co.kr)에서 App을 등록합니다.</GuideStep>
            <GuideStep n={2}>
              App에 다음 권한(Read)을 추가합니다.
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {MAKESHOP_REQUIRED_PERMISSIONS.map((s) => <span key={s} className="text-[10px] bg-white border border-slate-200 text-slate-500 px-2 py-0.5 rounded-full">{s}</span>)}
              </div>
            </GuideStep>
            <GuideStep n={3}>
              App의 <strong className="text-slate-800">Client ID·Secret</strong>과 <strong className="text-slate-800">상점 ID(shop_uid)</strong>를 아래에 입력하고 연동하기를 누릅니다.
            </GuideStep>
          </div>

          {/* 입력 — shop_uid + Client ID + Secret */}
          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">상점 ID (shop_uid)</label>
              <input
                type="text"
                value={p.shopUid}
                onChange={(e) => p.onShopUidChange(e.target.value)}
                placeholder="메이크샵 상점 ID"
                className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-300"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Client ID</label>
              <input
                type="text"
                value={p.clientId}
                onChange={(e) => p.onClientIdChange(e.target.value)}
                placeholder="App Client ID"
                className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-300 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Client Secret</label>
              <div className="relative">
                <input
                  type={p.showSecret ? 'text' : 'password'}
                  value={p.clientSecret}
                  onChange={(e) => p.onClientSecretChange(e.target.value)}
                  placeholder="App Client Secret"
                  className="w-full px-3 py-2 pr-10 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-300 font-mono"
                />
                <button type="button" onClick={p.onToggleSecret} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600" title={p.showSecret ? '숨기기' : '보기'}>
                  {p.showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <button onClick={p.onConnect} disabled={p.connecting || !p.isAdmin || !p.shopUid.trim() || !p.clientId.trim() || !p.clientSecret.trim()} className="w-full px-4 py-2.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-sm font-medium rounded-lg disabled:opacity-40 flex items-center justify-center gap-2">
            {p.connecting ? <><Loader2 className="w-4 h-4 animate-spin" /> 연동 확인 중...</> : <><Link2 className="w-4 h-4" /> 연동하기</>}
          </button>
          {!p.isAdmin && NOT_ADMIN_NOTE}
          <div className="text-[10px] text-slate-400 italic">Client Secret은 한줄로 서버에 안전 보관되며 화면에 다시 표시되지 않습니다.</div>
        </div>
      )}

      {/* ★ 2026-07-06 메이크샵 SDK 설치 (방문·장바구니 수집 + 인앱 메시지 표시) — 주문 API와 별개. 메이크샵은 자동삽입 불가라 디자인 편집 복붙. */}
      <div className="mt-5 pt-5 border-t border-slate-200 space-y-4">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-violet-700" />
          <h3 className="text-sm font-bold text-slate-900">SDK 설치: 방문·장바구니 수집 + 인앱 메시지 표시</h3>
        </div>
        <div className="text-[11px] text-slate-500 -mt-2">회원·주문 동기화(위)와 별개입니다. 방문·장바구니 수집과 <strong className="text-slate-700">인앱 메시지 표시</strong>는 쇼핑몰 페이지에 아래 스크립트가 설치돼야 작동합니다. 메이크샵 관리자 &gt; 개별디자인(디자인 편집)에서 모든 페이지에 공통 적용되는 상단 HTML(&lt;head&gt;)에 붙여넣으세요. PC·모바일 디자인 양쪽 모두 필요합니다.</div>
        <div className="space-y-3">
          <pre className="bg-slate-100 border border-slate-200 rounded-xl p-3 text-[11px] text-emerald-800 overflow-x-auto whitespace-pre-wrap break-all">{makeshopHead}</pre>
          <button type="button" onClick={() => p.onCopy(makeshopHead, '메이크샵 설치 스크립트')} className="px-3 py-2 bg-indigo-200 hover:bg-indigo-200 text-slate-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5">
            <Copy className="w-3.5 h-3.5" />복사
          </button>
          <div className="text-[10px] text-amber-700 italic">설치 후 "수집 허용 도메인"에 쇼핑몰 도메인을 등록해야 수집·인앱 표시가 시작됩니다.</div>
        </div>
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════
// 아임웹 — OAuth (siteCode)
// ════════════════════════════════════════════════════════════════════

export interface CdpImwebConnectFormProps {
  status: ImwebStatus | null;
  isAdmin: boolean;
  connecting: boolean;
  siteCode: string;
  onSiteCodeChange: (v: string) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  publicKey: string | null | undefined;
  onCopy: (text: string, label: string) => void;
}

export function CdpImwebConnectForm(p: CdpImwebConnectFormProps) {
  const imwebHead = buildSdkScriptTag(p.publicKey);
  return (
    <div id="section-imweb" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex items-center gap-2 mb-4">
        <LayoutTemplate className="w-5 h-5 text-indigo-700" />
        <h2 className="text-base font-bold text-slate-900">아임웹 연동</h2>
        <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-medium">imweb OAuth</span>
      </div>

      {p.status?.connected ? (
        <div className="space-y-3">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 flex items-start gap-3">
            <Check className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
            <div className="flex-1">
              <div className="text-sm font-medium text-emerald-900">{p.status.site_code} 아임웹 연동됨</div>
              <div className="text-xs text-emerald-700 mt-1">status: {p.status.status} · 토큰 만료: {p.status.token_expires_at ? new Date(p.status.token_expires_at).toLocaleString('ko-KR') : '-'}</div>
            </div>
          </div>
          {p.isAdmin && (
            <button onClick={p.onDisconnect} className="px-4 py-2 bg-rose-100 border border-rose-300 hover:bg-rose-100 text-rose-800 text-sm font-medium rounded-lg flex items-center gap-2">
              <Unlink className="w-4 h-4" /> 연동 해제
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-violet-50 border border-violet-200 rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-violet-900">아임웹 연결 · 2단계</div>
            <GuideStep n={1}>
              아임웹 앱스토어에서 <strong className="text-slate-800">한줄로</strong> 앱을 추가하면 전달되는 <strong className="text-slate-800">사이트 코드(siteCode)</strong>를 확인합니다.
            </GuideStep>
            <GuideStep n={2}>
              사이트 코드를 아래에 입력하고 연결하면 새 창에서 아임웹 승인이 이어집니다.
            </GuideStep>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">사이트 코드(siteCode)</label>
            <input
              type="text"
              value={p.siteCode}
              onChange={(e) => p.onSiteCodeChange(e.target.value)}
              placeholder="예: S2025012450f7813d2ddau"
              className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-300 font-mono"
            />
          </div>

          <button onClick={p.onConnect} disabled={p.connecting || !p.isAdmin || !p.siteCode.trim()} className="w-full px-4 py-2.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-sm font-medium rounded-lg disabled:opacity-40 flex items-center justify-center gap-2">
            {p.connecting ? <><Loader2 className="w-4 h-4 animate-spin" /> 연결 준비 중...</> : <><Link2 className="w-4 h-4" /> 아임웹 연결</>}
          </button>
          {!p.isAdmin && NOT_ADMIN_NOTE}
          <div className="text-[10px] text-slate-400 italic">회원·주문·수신동의 읽기 전용.</div>
        </div>
      )}

      {/* ★ 2026-07-06 아임웹 SDK 설치 (방문·장바구니 수집 + 인앱 메시지 표시) — 주문 API와 별개. 아임웹은 자동삽입 불가라 코드 삽입 복붙. */}
      <div className="mt-5 pt-5 border-t border-slate-200 space-y-4">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-violet-700" />
          <h3 className="text-sm font-bold text-slate-900">SDK 설치: 방문·장바구니 수집 + 인앱 메시지 표시</h3>
        </div>
        <div className="text-[11px] text-slate-500 -mt-2">회원·주문 동기화(위)와 별개입니다. 방문·장바구니 수집과 <strong className="text-slate-700">인앱 메시지 표시</strong>는 사이트에 아래 스크립트가 설치돼야 작동합니다. 아임웹 관리자 화면의 코드 삽입(HEAD 영역)에 붙여넣으세요.</div>
        <div className="space-y-3">
          <pre className="bg-slate-100 border border-slate-200 rounded-xl p-3 text-[11px] text-emerald-800 overflow-x-auto whitespace-pre-wrap break-all">{imwebHead}</pre>
          <button type="button" onClick={() => p.onCopy(imwebHead, '아임웹 설치 스크립트')} className="px-3 py-2 bg-indigo-200 hover:bg-indigo-200 text-slate-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5">
            <Copy className="w-3.5 h-3.5" />복사
          </button>
          <div className="text-[10px] text-amber-700 italic">설치 후 "수집 허용 도메인"에 사이트 도메인을 등록해야 수집·인앱 표시가 시작됩니다.</div>
        </div>
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════
// 고도몰 — BYO 쇼핑몰 인증키(key)
// ════════════════════════════════════════════════════════════════════

export interface CdpGodoConnectFormProps {
  status: GodoStatus | null;
  isAdmin: boolean;
  connecting: boolean;
  apiKey: string;
  onApiKeyChange: (v: string) => void;
  showKey: boolean;
  onToggleKey: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
  publicKey: string | null | undefined;
  onCopy: (text: string, label: string) => void;
}

export function CdpGodoConnectForm(p: CdpGodoConnectFormProps) {
  const godoHead = buildSdkScriptTag(p.publicKey);
  const godoCart = `<script>\n  // 장바구니 담기 성공 시점(담기 버튼/AJAX 성공)에 호출\n  window.hjl && window.hjl.track('cart_add', {\n    product_name: "{=goodsView['goodsNm']}",\n    price: Number("{=gd_isset(goodsView['goodsPrice'],0)}"),\n    product_url: location.href,\n    quantity: 1\n  });\n</script>`;
  const blk = (label: string, code: string, copyLabel: string) => (
    <div key={copyLabel}>
      <div className="text-xs font-medium text-slate-600 mb-1.5">{label}</div>
      <pre className="bg-slate-100 border border-slate-200 rounded-xl p-3 text-[11px] text-emerald-800 overflow-x-auto whitespace-pre-wrap break-all">{code}</pre>
      <button type="button" onClick={() => p.onCopy(code, copyLabel)} className="mt-2 px-3 py-2 bg-indigo-200 hover:bg-indigo-200 text-slate-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5">
        <Copy className="w-3.5 h-3.5" />복사
      </button>
    </div>
  );

  return (
    <div id="section-godo" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex items-center gap-2 mb-4">
        <Server className="w-5 h-5 text-indigo-700" />
        <h2 className="text-base font-bold text-slate-900">고도몰 연동</h2>
        <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-medium">쇼핑몰 인증키</span>
      </div>

      {p.status?.connected ? (
        <div className="space-y-3">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 flex items-start gap-3">
            <Check className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
            <div className="flex-1">
              <div className="text-sm font-medium text-emerald-900">고도몰 연동됨</div>
              <div className="text-xs text-emerald-700 mt-1">
                연결: {p.status.connectedAt ? new Date(p.status.connectedAt).toLocaleString('ko-KR') : '-'}
                {p.status.lastSyncedAt ? ` · 마지막 수집 ${new Date(p.status.lastSyncedAt).toLocaleString('ko-KR')}` : ''}
              </div>
            </div>
          </div>
          {/* ★1028 K14 N2 — 수집 문제 칸(서버 분류 · 원인 문장 · 사람이 할 일만 붉은 칸 · 서버 원문 대신) */}
          {p.status.syncError && (
            p.status.problem?.kind === 'action'
              ? <div className="text-[12px] text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 flex items-start gap-1.5"><AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{CAUSE_SENTENCE[p.status.problem.cause]}</div>
              : <div className="text-[12px] text-slate-500">{p.status.problem ? CAUSE_SENTENCE[p.status.problem.cause] : UNKNOWN_PROBLEM_SENTENCE}</div>
          )}
          {p.isAdmin && (
            <button onClick={p.onDisconnect} className="px-4 py-2 bg-rose-100 border border-rose-300 hover:bg-rose-100 text-rose-800 text-sm font-medium rounded-lg flex items-center gap-2">
              <Unlink className="w-4 h-4" /> 연동 해제
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-violet-50 border border-violet-200 rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-violet-900">쇼핑몰 인증키 연결 · 2단계</div>
            <GuideStep n={1}>고도몰 쇼핑몰 관리자에서 한줄로 API 사용을 신청하고 <strong className="text-slate-800">쇼핑몰 인증키(key)</strong>를 발급받습니다.</GuideStep>
            <GuideStep n={2}>발급된 인증키를 아래에 입력해 연결합니다.</GuideStep>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">쇼핑몰 인증키(key)</label>
            <div className="relative">
              <input
                type={p.showKey ? 'text' : 'password'}
                value={p.apiKey}
                onChange={(e) => p.onApiKeyChange(e.target.value)}
                placeholder="고도몰에서 발급받은 인증키"
                className="w-full px-3 py-2 pr-10 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-300 font-mono"
              />
              <button type="button" onClick={p.onToggleKey} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600" title={p.showKey ? '숨기기' : '보기'}>
                {p.showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button onClick={p.onConnect} disabled={p.connecting || !p.isAdmin || !p.apiKey.trim()} className="w-full px-4 py-2.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-sm font-medium rounded-lg disabled:opacity-40 flex items-center justify-center gap-2">
            {p.connecting ? <><Loader2 className="w-4 h-4 animate-spin" /> 연결 확인 중...</> : <><Link2 className="w-4 h-4" /> 저장하고 고도몰 연동</>}
          </button>
          {!p.isAdmin && NOT_ADMIN_NOTE}
          <div className="text-[10px] text-slate-400 italic">인증키는 한줄로 서버에 안전 보관되며 화면에 다시 표시되지 않습니다.</div>
        </div>
      )}

      {/* ★ 2026-07-03 고도몰 SDK 설치 (행동·회원 수집) — 주문 API 키와 별개. 고도몰은 자동삽입 불가라 스킨 복붙. */}
      <div className="mt-5 pt-5 border-t border-slate-200 space-y-4">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-violet-700" />
          <h3 className="text-sm font-bold text-slate-900">SDK 설치: 방문·장바구니 수집</h3>
        </div>
        <div className="text-[11px] text-slate-500 -mt-2">주문(위)과 별개입니다. 방문·장바구니까지 수집하려면 고도몰 스킨(PC·모바일 각각)에 아래를 붙여넣으세요. 고도몰5 표준 치환코드라 수정 없이 동작합니다. 회원과 구매는 위 주문 수집이 한줄로 고객과 이어 줍니다(페이지의 회원 번호만으로는 본인 확인이 되지 않아 고객과 잇지 않습니다).</div>
        <div className="space-y-4">
          {blk('① 설치 스크립트: 모든 페이지 스킨 <head>', godoHead, '고도몰 설치 스크립트')}
          {blk('② 장바구니 담기: 상품상세(goods_view) 스킨', godoCart, '고도몰 장바구니 코드')}
          <div className="text-[10px] text-amber-700 italic">PC·모바일 스킨 양쪽에 넣어야 합니다. 그리고 "수집 허용 도메인"에 몰 도메인을 등록해야 수집이 시작됩니다.</div>
        </div>
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════
// 우커머스(워드프레스) — 몰별 REST 키 + 우리가 발급한 웹훅 secret (★2026-09-14 W4)
//   설계서 = docs/2026-09-14-woocommerce-integration-design.md §3 화면 층
//   한 회사가 몰 여러 개(고객사 4몰)를 붙인다 — 목록 + 추가 폼. 상태 응답에는 키·secret 값이 없고,
//   secret 은 저장·재발급 응답(issued)에서 한 번만 보여준다.
// ════════════════════════════════════════════════════════════════════

export interface WooMallStatus {
  mallId: string;
  siteUrl: string;
  status: string;
  connected: boolean;
  connectedAt: string | null;
  lastSyncedAt: string | null;
  webhookUrl: string;
  hasRestKeys: boolean;
  consentMetaKey: string | null;
  /** ★2026-09-18 분류 코드(없으면 회사 공용) */
  storeCode?: string | null;
  syncError: { message: string; code: string; at: string | null } | null;
  /** ★1028 K7 서버 분류(없으면 null) */
  problem?: IntegrationProblem | null;
  /** ★1028 M11 웹훅을 누가 만드나(서버 판정) */
  webhookOwner?: 'auto' | 'manual';
  /** ★2026-09-21 기존 회원·주문 가져오기 진행(수십 분~수 시간 · 백그라운드). 옛 서버 응답엔 없다 → optional */
  backfill?: { stage: 'customers' | 'orders' | 'done'; customersImported: number; ordersImported: number; noPhone?: number; failed?: number; truncated: boolean; doneAt: string | null } | null;
  /** ★2026-10-27 회원 정보 다시 맞추기(서버 사유 = reread · 첫 가져오기를 끝낸 몰만). 옛 서버 응답엔 없다 → optional */
  memberReread?: { reason: 'reread'; running: boolean; lastDoneAt: string | null } | null;
}

/**
 * ★2026-09-18 서버가 주체 범위를 이미 적용해 내려 준다(설계서 docs/2026-09-18-mall-integration-user-scope-design.md §3-5 · §3-7).
 * 관리자 = 회사 전체 몰 + 등록부(store_code_options) · 사용자 = 자기 분류 코드 몰만 + connect_store_codes · 잠긴 계정 = 빈 목록 + 사유.
 * 화면은 이 값을 그리기만 한다 — 권한을 다시 계산하지 않는다.
 */
export interface WooStatus {
  connected: boolean;
  malls: WooMallStatus[];
  can_connect?: boolean;
  lock_reason?: string | null;
  lock_message?: string | null;
  connect_store_codes?: string[];
  store_code_options?: string[];
}

/** 저장·재발급 응답에서 받은 1회 노출 값 */
export interface WooIssuedSecret {
  mallId: string;
  webhookUrl: string;
  webhookSecret: string;
}

export interface CdpWooConnectFormProps {
  status: WooStatus | null;
  /** 관리자 여부 — 다른 폼과 시그니처를 맞추기 위해 남긴다. ★2026-09-18 우커머스 잠금은 이 값이 아니라 서버 canConnect 로만 */
  isAdmin: boolean;
  /** ★2026-09-18 서버 판정 — 이 계정이 몰을 연결·해제할 수 있는가(관리자 · 분류 코드 배정 사용자) */
  canConnect: boolean;
  /** 잠긴 이유(서버 문장) · 연결 가능하면 null */
  lockMessage: string | null;
  /** 관리자: 회사 등록부의 분류 코드 목록(선택 칸) · 비어 있으면 칸을 그리지 않는다 */
  storeCodeOptions: string[];
  /** 사용자: 내게 배정된 분류 코드(1개면 안내 한 줄 · 여러 개면 선택) */
  connectStoreCodes: string[];
  /** 이번에 붙일 몰의 분류 코드(선택값 · 빈 문자열 = 관리자의 회사 공용) */
  storeCode: string;
  onStoreCodeChange: (v: string) => void;
  connecting: boolean;
  siteUrl: string;
  onSiteUrlChange: (v: string) => void;
  consumerKey: string;
  onConsumerKeyChange: (v: string) => void;
  consumerSecret: string;
  onConsumerSecretChange: (v: string) => void;
  consentMetaKey: string;
  onConsentMetaKeyChange: (v: string) => void;
  showSecret: boolean;
  onToggleSecret: () => void;
  /** 1순위: 몰 저장 → 우커머스 관리자 승인 창(앱 인증) → 키·웹훅 자동 */
  onAuthorize: () => void;
  authorizing: boolean;
  /** 고급: REST 키 직접 입력 → 저장 → 연결 확인 + 백필 */
  onConnect: () => void;
  onDisconnect: (mallId: string) => void;
  onRotateSecret: (mallId: string) => void;
  /** ★1028 K8 플러그인 키 — rotate false = 지금 키 복사 · true = 새로 발급(확인 뒤) */
  onPluginKey: (mallId: string, rotate: boolean) => void;
  /** ★1028 N3 사람이 할 일이 있는 몰을 그 주소로 다시 승인 */
  onReauthorize?: (siteUrl: string) => void;
  issued: WooIssuedSecret | null;
  onDismissIssued: () => void;
  publicKey: string | null | undefined;
  onCopy: (text: string, label: string) => void;
}

const fmtKo = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('ko-KR') : '-');

export function CdpWooConnectForm(p: CdpWooConnectFormProps) {
  const malls = p.status?.malls ?? [];
  // ★2026-09-18 분류 코드 칸의 세 모양 — 관리자(등록부에서 선택 · 비움 = 회사 공용) / 사용자 1코드(안내 한 줄) / 사용자 여러 코드(내 코드 중 선택)
  const userCodes = p.connectStoreCodes || [];
  const adminOptions = p.storeCodeOptions || [];
  const storeCodeField = !p.canConnect ? null
    : userCodes.length === 1 ? (
      <div className="text-[11px] text-slate-500 bg-white border border-slate-200 rounded-lg px-3 py-2">
        이 몰의 회원·주문은 <strong className="text-slate-800">{userCodes[0]}</strong> 분류 코드 고객으로 들어옵니다.
      </div>
    ) : userCodes.length > 1 ? (
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">분류 코드(내게 배정된 것 중 선택)</label>
        <select value={p.storeCode} onChange={(e) => p.onStoreCodeChange(e.target.value)} className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-indigo-300">
          <option value="">선택해 주세요</option>
          {userCodes.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
    ) : adminOptions.length > 0 ? (
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">분류 코드(선택 · 비우면 회사 공용)</label>
        <select value={p.storeCode} onChange={(e) => p.onStoreCodeChange(e.target.value)} className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-indigo-300">
          <option value="">회사 공용(분류 없음)</option>
          {adminOptions.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
    ) : null;
  const lockNote = !p.canConnect && p.lockMessage ? (
    <div className="flex items-start gap-2 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
      <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700" /><span>{p.lockMessage}</span>
    </div>
  ) : null;
  const wooHead = buildSdkScriptTag(p.publicKey);
  const wooBody = buildWooBodyAttrsSnippet();
  const guideFor = (m: { mallId: string; siteUrl: string; webhookUrl: string; hasRestKeys: boolean; consentMetaKey: string | null; syncError?: WooMallStatus['syncError'] }) =>
    buildWooDeveloperText({ mallId: m.mallId, siteUrl: m.siteUrl, webhookUrl: m.webhookUrl, sdkKey: p.publicKey || null, consentMetaKey: m.consentMetaKey, needsRestKeys: !m.hasRestKeys, lastError: m.syncError ? `${m.syncError.code} ${m.syncError.message}` : null });
  const issuedMall = p.issued ? malls.find((m) => m.mallId === p.issued!.mallId) : undefined;

  const blk = (label: string, code: string, copyLabel: string) => (
    <div key={copyLabel}>
      <div className="text-xs font-medium text-slate-600 mb-1.5">{label}</div>
      <pre className="bg-slate-100 border border-slate-200 rounded-xl p-3 text-[11px] text-emerald-800 overflow-x-auto whitespace-pre-wrap break-all">{code}</pre>
      <button type="button" onClick={() => p.onCopy(code, copyLabel)} className="mt-2 px-3 py-2 bg-indigo-200 hover:bg-indigo-200 text-slate-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5">
        <Copy className="w-3.5 h-3.5" />복사
      </button>
    </div>
  );

  return (
    <div id="section-woocommerce" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex items-center gap-2 mb-4">
        <Blocks className="w-5 h-5 text-fuchsia-700" />
        <h2 className="text-base font-bold text-slate-900">우커머스 연동</h2>
        <span className="text-xs bg-fuchsia-100 text-fuchsia-800 px-2 py-0.5 rounded-full font-medium">REST 키 + 웹훅 · 몰별</span>
      </div>

      {/* 1회 노출 — 저장·재발급 직후 웹훅 주소와 비밀키 */}
      {p.issued && (
        <div className="mb-5 bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
            <div className="flex-1 text-xs text-amber-900 leading-relaxed">
              <strong className="text-slate-900">{p.issued.mallId}</strong> 웹훅 비밀키입니다. 이 화면을 닫으면 다시 볼 수 없습니다(재발급은 가능). 고객사 개발자에게 사적 경로로 전달하세요.
            </div>
            <button type="button" onClick={p.onDismissIssued} className="p-1 text-slate-400 hover:text-slate-700" title="닫기"><X className="w-4 h-4" /></button>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 mb-1">웹훅 전송 URL</div>
            <div className="flex gap-2">
              <code className="flex-1 bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-[11px] text-emerald-800 break-all">{p.issued.webhookUrl}</code>
              <button type="button" onClick={() => p.onCopy(p.issued!.webhookUrl, '웹훅 URL')} className="px-3 py-2 bg-indigo-200 hover:bg-indigo-200 text-slate-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"><Copy className="w-3.5 h-3.5" />복사</button>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 mb-1">웹훅 비밀키(Secret)</div>
            <div className="flex gap-2">
              <code className="flex-1 bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-[11px] text-amber-800 font-mono break-all">{p.issued.webhookSecret}</code>
              <button type="button" onClick={() => p.onCopy(p.issued!.webhookSecret, '웹훅 비밀키')} className="px-3 py-2 bg-indigo-200 hover:bg-indigo-200 text-slate-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"><Copy className="w-3.5 h-3.5" />복사</button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => p.onCopy(guideFor({ mallId: p.issued!.mallId, siteUrl: issuedMall?.siteUrl || `https://${p.issued!.mallId}/`, webhookUrl: p.issued!.webhookUrl, hasRestKeys: issuedMall?.hasRestKeys ?? !!p.consumerKey.trim(), consentMetaKey: issuedMall?.consentMetaKey ?? (p.consentMetaKey.trim() || null) }), '개발자 전달용 안내')}
            className="w-full px-4 py-2.5 bg-violet-100 hover:bg-violet-200 text-violet-900 text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2"
          >
            <FileText className="w-4 h-4" /> 개발자에게 보낼 안내 복사(비밀키 제외)
          </button>
        </div>
      )}

      {/* 연결된 몰 목록 */}
      {malls.length > 0 && (
        <div className="space-y-3 mb-5">
          {malls.map((m) => (
            <div key={m.mallId} className={`rounded-xl border p-4 ${m.connected ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-slate-200'}`}>
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900 truncate">{m.mallId}</span>
                    {m.connected
                      ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 font-medium inline-flex items-center gap-1"><Check className="w-3 h-3" />연결됨</span>
                      : <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-medium">첫 웹훅·연결 확인 대기</span>}
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white text-slate-500 border border-slate-200">{m.hasRestKeys ? '주기 수집 + 웹훅' : '웹훅 전용'}</span>
                    {m.storeCode
                      ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 border border-violet-200 font-medium">분류 코드 {m.storeCode}</span>
                      : <span className="text-[10px] px-2 py-0.5 rounded-full bg-white text-slate-400 border border-slate-200">회사 공용</span>}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    연결 {fmtKo(m.connectedAt)} · 마지막 수집 {fmtKo(m.lastSyncedAt)}{m.consentMetaKey ? ` · 수신동의 키 ${m.consentMetaKey}` : ' · 수신동의 키 미설정'}
                  </div>
                  {m.backfill && m.backfill.stage !== 'done' && (
                    <div className="mt-2 text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
                      <Loader2 className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${m.syncError ? '' : 'animate-spin'}`} />
                      <span>
                        기존 회원·주문을 가져오는 중입니다 · 회원 {m.backfill.customersImported.toLocaleString()}명 · 주문 {m.backfill.ordersImported.toLocaleString()}건
                        {m.syncError ? ' · 잠시 멈췄고 30분 안에 멈춘 자리부터 자동으로 이어집니다.' : ' · 몰 규모에 따라 몇 시간 걸릴 수 있고 창을 닫아도 계속됩니다.'}
                      </span>
                    </div>
                  )}
                  {m.backfill?.stage === 'done' && (
                    <div className="mt-1 text-[11px] text-slate-400">
                      기존 데이터 가져오기 완료 · 회원 {m.backfill.customersImported.toLocaleString()}명 · 주문 {m.backfill.ordersImported.toLocaleString()}건
                      {(m.backfill.noPhone ?? 0) > 0 ? ` · 휴대폰 번호가 없어 넣지 않은 ${(m.backfill.noPhone ?? 0).toLocaleString()}건` : ''}
                      {(m.backfill.failed ?? 0) > 0 ? ` · 형식 문제로 건너뛴 ${(m.backfill.failed ?? 0).toLocaleString()}건` : ''}
                      {m.backfill.truncated ? ' · 상한에 닿아 일부만 가져왔습니다' : ''}
                    </div>
                  )}
                  {m.memberReread?.reason === 'reread' && (
                    <div className="mt-0.5 text-[11px] text-slate-400">매주 새벽 회원 정보를 다시 맞춰요</div>
                  )}
                  {/* ★1028 K7 — 사람이 할 일(action)만 붉은 칸 · 기다리면 풀리는 것은 회색 한 줄 · 서버 원문은 개발자 안내 복사에만 */}
                  {m.syncError && m.problem?.kind === 'action' && (
                    <div className="mt-2 text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 inline-flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {CAUSE_SENTENCE[m.problem.cause]}
                    </div>
                  )}
                  {m.syncError && m.problem?.kind !== 'action' && (
                    <div className="mt-1 text-[11px] text-slate-500">{m.problem ? CAUSE_SENTENCE[m.problem.cause] : UNKNOWN_PROBLEM_SENTENCE}</div>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {p.isAdmin && m.problem?.kind === 'action' && p.onReauthorize && (
                  <button type="button" onClick={() => p.onReauthorize!(m.siteUrl)} className="px-3 py-1.5 bg-rose-100 hover:bg-rose-200 text-rose-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" />다시 승인</button>
                )}
                <button type="button" onClick={() => p.onCopy(guideFor(m), '개발자 전달용 안내')} className="px-3 py-1.5 bg-violet-100 hover:bg-violet-200 text-violet-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" />개발자 안내 복사</button>
                <button type="button" onClick={() => p.onCopy(m.webhookUrl, '웹훅 URL')} className="px-3 py-1.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"><Copy className="w-3.5 h-3.5" />웹훅 URL</button>
                {p.canConnect && (
                  <>
                    <button type="button" onClick={() => p.onPluginKey(m.mallId, false)} className="px-3 py-1.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 rounded-lg text-xs font-medium inline-flex items-center gap-1.5" title="워드프레스 한줄로 플러그인 설정에 넣는 키 · 이 몰 회원 토큰만 받는다"><KeyRound className="w-3.5 h-3.5" />플러그인 키 복사</button>
                    <button type="button" onClick={() => p.onPluginKey(m.mallId, true)} className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" />플러그인 키 새로 발급</button>
                    {/* ★1028 M11 — 1클릭 연결 몰(웹훅 = 30분 점검이 만든다)은 비밀키 재발급 버튼을 보이지 않는다 */}
                    {m.webhookOwner !== 'auto' && (
                      <button type="button" onClick={() => p.onRotateSecret(m.mallId)} className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" />비밀키 재발급</button>
                    )}
                    <button type="button" onClick={() => p.onDisconnect(m.mallId)} className="px-3 py-1.5 bg-rose-100 border border-rose-300 hover:bg-rose-100 text-rose-800 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"><Unlink className="w-3.5 h-3.5" />해제</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 몰 추가 — 1순위 = 관리자 승인(앱 인증 · 키·웹훅 자동) · 고급 = REST 키 직접 입력 */}
      <div className="space-y-4">
        <div className="bg-violet-50 border border-violet-200 rounded-xl p-4 space-y-3">
          <div className="text-xs font-semibold text-violet-900">{malls.length > 0 ? '몰 추가' : '몰 연결 · 클릭 1회'}</div>
          <GuideStep n={1}>쇼핑몰 주소를 넣고 <strong className="text-slate-800">관리자 승인으로 연결</strong>을 누르면 그 몰의 우커머스 승인 창이 열립니다.</GuideStep>
          <GuideStep n={2}>몰 관리자로 로그인해 "승인"을 누르면 REST 키와 웹훅 {WOO_WEBHOOK_TOPICS.length}개({WOO_WEBHOOK_TOPICS.map((t) => WOO_TOPIC_LABEL[t].split('(')[0]).join('·')})가 자동으로 만들어지고 최근 90일 회원·주문이 들어옵니다.</GuideStep>
          <GuideStep n={3}>마케팅 수신동의를 커스텀 필드로 받고 있다면 그 필드의 메타키를 적어 주세요(코드엠샵 회원가입 폼이면 <code className="text-emerald-800">mssms_agreement_label</code>). 비워 두면 수신동의는 반영되지 않습니다(기본 미동의).</GuideStep>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">쇼핑몰 주소</label>
            <input
              type="text"
              value={p.siteUrl}
              onChange={(e) => p.onSiteUrlChange(e.target.value)}
              placeholder="https://www.example.com"
              className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-300 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">마케팅 수신동의 메타키(선택)</label>
            <input
              type="text"
              value={p.consentMetaKey}
              onChange={(e) => p.onConsentMetaKeyChange(e.target.value)}
              placeholder="예: mssms_agreement_label"
              className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-300 font-mono"
            />
          </div>
        </div>

        {storeCodeField}
        {lockNote}

        <button onClick={p.onAuthorize} disabled={p.authorizing || p.connecting || !p.canConnect || !p.siteUrl.trim()} className="w-full px-4 py-2.5 bg-fuchsia-100 hover:bg-fuchsia-200 text-fuchsia-900 text-sm font-medium rounded-lg disabled:opacity-40 flex items-center justify-center gap-2">
          {p.authorizing ? <><Loader2 className="w-4 h-4 animate-spin" /> 승인 창을 여는 중...</> : <><ExternalLink className="w-4 h-4" /> 우커머스 관리자 승인으로 연결</>}
        </button>
        <div className="text-[10px] text-slate-400 italic">승인 창에서 몰 관리자 로그인이 필요합니다. 키는 우커머스가 한줄로 서버로 직접 전달하며 화면에 표시되지 않습니다. 몰 주소는 수집 허용 도메인에 자동 등록됩니다.</div>

        <details className="group rounded-xl border border-slate-200 bg-white">
          <summary className="cursor-pointer select-none px-4 py-3 text-xs font-medium text-slate-500 hover:text-slate-700 flex items-center gap-2">
            <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" /> 직접 입력(고급): REST 키를 우커머스에서 직접 발급해 넣기
          </summary>
          <div className="px-4 pb-4 space-y-3">
            <div className="text-[11px] text-slate-400">우커머스 관리자 → 설정 → 고급 → REST API 에서 <strong className="text-slate-600">읽기/쓰기</strong> 권한 키를 만들어 넣으면, 저장 뒤 연결 확인과 웹훅 생성을 한줄로가 시도합니다. 읽기 전용 키면 웹훅은 위 안내대로 개발자가 직접 만듭니다.</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Consumer key</label>
                <input
                  type="text"
                  value={p.consumerKey}
                  onChange={(e) => p.onConsumerKeyChange(e.target.value)}
                  placeholder="ck_ 로 시작"
                  className="w-full px-3 py-2 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Consumer secret</label>
                <div className="relative">
                  <input
                    type={p.showSecret ? 'text' : 'password'}
                    value={p.consumerSecret}
                    onChange={(e) => p.onConsumerSecretChange(e.target.value)}
                    placeholder="cs_ 로 시작"
                    className="w-full px-3 py-2 pr-10 bg-violet-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-300 font-mono"
                  />
                  <button type="button" onClick={p.onToggleSecret} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600" title={p.showSecret ? '숨기기' : '보기'}>
                    {p.showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
            <button onClick={p.onConnect} disabled={p.connecting || p.authorizing || !p.canConnect || !p.siteUrl.trim()} className="w-full px-4 py-2.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-sm font-medium rounded-lg disabled:opacity-40 flex items-center justify-center gap-2">
              {p.connecting ? <><Loader2 className="w-4 h-4 animate-spin" /> 저장하고 연결 확인 중...</> : <><Link2 className="w-4 h-4" /> 저장하고 연결 확인</>}
            </button>
            <div className="text-[10px] text-slate-400 italic">REST 키는 한줄로 서버에 보관되며 화면에 다시 표시되지 않습니다. 키 없이 주소만 저장하면 웹훅 첫 수신이 연결 신호가 됩니다.</div>
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <a href="/api/woocommerce/plugin.zip" download className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 font-medium">
            <Blocks className="w-3.5 h-3.5" /> 한줄로 플러그인 다운로드(선택)
          </a>
          <span>워드프레스 플러그인 업로드에 그대로 올리면 수집 스크립트 삽입·수신동의 REST 노출이 자동입니다. 로그인 회원 식별은 위 몰 줄의 [플러그인 키 복사]로 받은 키를 플러그인 설정에 넣으면 켜집니다(이 몰 회원 토큰만 받는 키 · 몰 서버에만 저장 · 페이지에 실리지 않음). 주문·회원 동기화는 위 승인 연결만으로 됩니다.</span>
        </div>
      </div>

      {/* SDK 설치 — 주문 API 와 별개(방문·장바구니 수집). 워드프레스는 테마 <head> 한 줄. */}
      <div className="mt-5 pt-5 border-t border-slate-200 space-y-4">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-violet-700" />
          <h3 className="text-sm font-bold text-slate-900">SDK 설치: 방문·회원·장바구니 수집</h3>
        </div>
        <div className="text-[11px] text-slate-500 -mt-2">주문(위)과 별개입니다. 테마의 &lt;head&gt; 에 아래 한 줄을 넣으면 방문·장바구니가 들어옵니다. 회원 식별(②)은 선택이며 테마 &lt;body&gt; 태그 한 줄을 바꿉니다.</div>
        <div className="space-y-4">
          {blk('① 설치 스크립트: 테마 header.php 의 <head> 안(모든 페이지)', wooHead, '우커머스 설치 스크립트')}
          {blk('② 회원 식별(선택 · 한줄로 플러그인 1.0.3 과 플러그인 키 설정 필요): 테마 <body> 태그를 이렇게 바꿉니다', wooBody, '우커머스 회원 식별 코드')}
        </div>
      </div>
    </div>
  );
}
