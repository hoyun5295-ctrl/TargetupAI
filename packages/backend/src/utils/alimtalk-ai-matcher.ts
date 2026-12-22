/**
 * ★ CT-48: 알림톡 자동 템플릿 매칭 + 변수 자동 매핑 — D190 #3 (2026-05-22)
 * ★ 2026-12-06 Team 한줄로 §26-3 J-2 재작성 — 판정 한 곳 그대로(matchAlimtalkTemplate) · 순서:
 *   ① 목적 = 입력 목적 키(사전 CT campaign-purpose.ts · 입구가 사전으로 확인) · 없으면 문장 → 사전 안 닫힌 고르기(「없음」 포함 · 차감 0)
 *   ② 보낼 수 있는 것만 = 승인 템플릿 중 kakaoSendStateView(목록 셋과 같은 판정)가 정상이거나 모름인 것
 *   ③ 두 겹 후보 = 1순위 목적 카테고리(옛 코드 포함) · 2순위 넓은 칸 · 그 밖 = 후보 아님 · 1순위 하나 = 그것(AI 0 · 차감 0) · 여럿 = 그 안에서만 AI 순위
 *   ④ 변수 = 발송 사전 한 곳(prepareFieldMappings = 표준 필드 이름 · 별칭 + 그 회사 사용자 칸) · 못 채운 변수 = 「명단에 ○○ 열이 필요해요」(탈락 아님)
 *   ⑤ 광고성 목적 = 알림톡 후보 0 · 브랜드메시지 템플릿(ACTIVE · 프로필 정상) 안 순위
 *   ⑥ 0건 = 「맞는 템플릿 없음」(새 템플릿 초안은 Team 한결)
 *   문장 고르기 AI 실패 = 키워드 대체(종전 R360 규칙 · 0원).
 *
 * ⛔ 영구 원칙
 *   - AI 추천만 — 회사 admin 검토 + 승인 후 발송 (AI 단독 실행 X)
 *   - 회사 격리 — 본 회사 보유 템플릿만
 */

import { extractJsonFromAiText, aiStr } from './ai-json';   // ★ 2026-09-30 WP4 AI 응답 JSON 파싱 = CT(문자열 안 제어문자 복구)
import { query } from '../config/database';
import { callAIWithFallback } from '../services/ai';
import { runChargedAi } from './ai-credit';
import { getCreditCost } from './ai-credit-calc';
import { buildMemoryPromptContext } from './company-memory';
import { withTemplateStateViews, senderProfileNormalSql } from './kakao-template-state';
import { kakaoTemplateSelectColumns } from './kakao-template-columns';
import { prepareFieldMappings } from './messageUtils';
import { CAMPAIGN_PURPOSES, KAKAO_BROAD_CODES, purposeOf, purposeCodes, type CampaignPurpose } from './campaign-purpose';

/** 매칭 프롬프트에 싣는 후보 상한(본문 200자 × N · 프롬프트 길이 보호) */
const MATCH_CANDIDATES_MAX = 80;

// ════════════════════════════════════════════════════════════════════
// 타입
// ════════════════════════════════════════════════════════════════════

export interface AlimtalkTemplate {
  id: string;
  template_code: string;
  template_name: string;
  profile_id: string;
  profile_name?: string | null;
  content: string;
  status: string;
  category?: string | null;
  message_type?: string | null;
  emphasize_type?: string | null;
  emphasize_title?: string | null;
}

export interface VariableMapping {
  templateVariable: string;       // 예: #{고객명}
  customerFieldKey: string | null; // 고객 행 칸(표준 = 칼럼 · 사용자 칸 = custom_fields 키) / null (미매핑)
  customerFieldLabel: string | null;
  reasoning: string;               // 매핑 근거 (사용자 노출용)
  isExactMatch: boolean;
}

export interface BrandCandidate {
  id: string;
  templateKey: string;
  name: string;
  content: string;
  profileId: string;
  profileName: string | null;
  matchScore: number;
  matchReason: string;
  variableMappings: VariableMapping[];
  unfilledVariables: string[];
}

export interface AlimtalkMatchResult {
  matched: boolean;
  template: AlimtalkTemplate | null;
  matchScore: number;              // 0~100 (정합도)
  matchReason: string;             // 매칭 근거 (한국어, 사용자 노출용)
  variableMappings: VariableMapping[];
  alternativeTemplates: Array<{    // 차선 추천 (최대 3건 · 변수 모자란 것은 뒤로)
    template: AlimtalkTemplate;
    matchScore: number;
    matchReason: string;
  }>;
  suggestion: string | null;       // 정합 0건 시 회사 admin 안내 텍스트
  /** ★ 2026-10-25 #112 — 후보 상한을 넘어 최신 N개만 봤을 때 사람 문장(없으면 칸 없음) */
  note?: string;
  /** ★ 2026-12-06 J-2 — 고른 목적(사전 키 · 이름) · 못 고름 = null */
  purpose?: { key: string; name: string } | null;
  /** ★ 2026-12-06 J-2 ④ — 고른 템플릿에서 못 채운 변수(#{…}) */
  unfilledVariables?: string[];
  /** ★ 2026-12-06 J-2 ⑤ — 광고성 목적의 브랜드메시지 후보(알림톡 후보 0) */
  brandTemplates?: BrandCandidate[];
}

export interface MatchInput {
  companyId: string;
  campaignObjective: string;       // 자연어 캠페인 의도
  campaignType?: string;           // 'onboarding' / 'repeat' / 'dormant' 등 (선택 · 키워드 대체용)
  /** ★ 2026-12-06 J-2 ① — 사전 목적 키(입구가 purposeOf 로 확인한 값) */
  purposeKey?: string;
}

// ════════════════════════════════════════════════════════════════════
// ④ 변수 — 발송 사전 한 곳(손 표 0)
// ════════════════════════════════════════════════════════════════════

/** 템플릿 변수 추출 — #{변수명} */
export function extractTemplateVariables(content: string): string[] {
  const matches = content?.match(/#\{[^}]+\}/g) || [];
  return Array.from(new Set(matches));
}

type VarMapper = (content: string) => { mappings: VariableMapping[]; unfilled: string[] };

/** 그 회사 발송 사전(표준 필드 이름 · 별칭 + 사용자 칸 이름)으로 #{…} 를 잇는다 · 같은 이름만(짐작 연결 0) */
export async function variableMapperFor(companyId: string): Promise<VarMapper> {
  const fm: Record<string, { column: string }> = await prepareFieldMappings(companyId).catch(() => ({}));
  return (content: string) => {
    const mappings: VariableMapping[] = [];
    const unfilled: string[] = [];
    for (const variable of extractTemplateVariables(content)) {
      const inner = variable.replace(/^#\{|\}$/g, '').trim();
      const name = fm[inner] ? inner : fm[inner.replace(/\s+/g, '')] ? inner.replace(/\s+/g, '') : null;
      const m = name ? fm[name] : null;
      if (!m?.column) unfilled.push(variable);
      mappings.push({
        templateVariable: variable,
        customerFieldKey: m?.column || null,
        customerFieldLabel: m?.column ? name : null,
        reasoning: m?.column ? `고객 칸 「${name}」에 연결` : `명단에 ${inner} 열이 필요해요`,
        isExactMatch: !!m?.column,
      });
    }
    return { mappings, unfilled };
  };
}

// ════════════════════════════════════════════════════════════════════
// 후보 · 순위
// ════════════════════════════════════════════════════════════════════

interface Cand { id: string; name: string; categoryLine: string; extra: string; content: string; text: string }
interface Ranked { bestId: string | null; score: number; reason: string; alts: Array<{ id: string; score: number; reason: string }>; suggestion: string | null }

const NO_MATCH_SUGGESTION = '정합되는 알림톡 템플릿이 없습니다. 캠페인 의도에 맞는 템플릿을 추가 등록해주세요.';

/** ② 보낼 수 있는 승인 템플릿(정상 · 모름) · 최신순 · ★ 2026-12-22 C201 ⑤ 회사가 숨긴 것은 추천하지 않는다(칸 목록 = 실제 표 · 칸이 없으면 전부 보이는 것) */
async function sendableTemplates(companyId: string): Promise<AlimtalkTemplate[]> {
  const tplRes = await query(
    `SELECT ${await kakaoTemplateSelectColumns()}, p.profile_name
     FROM kakao_templates t
     LEFT JOIN kakao_sender_profiles p ON p.id = t.profile_id
     WHERE t.company_id = $1::uuid AND UPPER(t.status) IN ('APPROVED', 'APR', 'A')
     ORDER BY t.created_at DESC`,
    [companyId],
  );
  const viewed = await withTemplateStateViews(query, (tplRes.rows as any[]).filter((r) => !r.hidden_at));
  return viewed
    .filter((r) => !r.state_view || r.state_view.code === 'normal')
    .map((r: any) => ({
      id: r.id, template_code: r.template_code, template_name: r.template_name, profile_id: r.profile_id, profile_name: r.profile_name,
      content: r.content || '', status: r.status, category: r.category, message_type: r.message_type,
      emphasize_type: r.emphasize_type, emphasize_title: r.emphasize_title,
    }));
}

/** 카테고리 이름 · 포함 기준 글(AI 에 넘김) */
async function categoryLines(codes: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!codes.length) return out;
  const r = await query(
    `SELECT category_code, name, group_name, inclusion FROM kakao_template_categories WHERE category_code = ANY($1::text[])`,
    [codes],
  ).catch(() => ({ rows: [] as any[] }));
  for (const c of r.rows) out.set(String(c.category_code), `${c.group_name || ''} > ${c.name || ''}${c.inclusion ? ` (포함: ${String(c.inclusion).slice(0, 120)})` : ''}`);
  return out;
}

function templateCand(t: AlimtalkTemplate, cats: Map<string, string>): Cand {
  const code = String(t.category || '');
  return {
    id: t.id, name: t.template_name, content: t.content,
    categoryLine: `${code || '미분류'}${cats.get(code) ? ` ${cats.get(code)}` : ''}`,
    extra: `메시지 유형: ${t.message_type || 'BA'} / 강조: ${t.emphasize_type || 'NONE'} / 제목: ${t.emphasize_title || '(없음)'}`,
    text: `${t.template_name} ${t.content} ${t.category || ''} ${t.emphasize_title || ''}`,
  };
}

/** ① 문장만 온 때 — 사전 안 닫힌 고르기(「없음」 포함) · 차감 0 · 읽지 못함 = null(키워드 대체) */
async function pickPurpose(input: MatchInput): Promise<CampaignPurpose | 'none' | null> {
  const list = CAMPAIGN_PURPOSES.map((p) => `${p.key}: ${p.group} > ${p.name}${p.kind === 'ad' ? ' (광고성)' : ''}`).join('\n');
  try {
    const text = (await callAIWithFallback({
      model: 'sonnet',
      system: `캠페인 의도를 아래 목적 목록 중 하나로 고른다. 맞는 것이 없으면 none. 할인 · 혜택 · 구매 · 방문 유도가 있으면 광고성 목적을 고른다.\n응답 = JSON 하나만: {"purpose": "목적 키 또는 none"}\n\n[목적 목록]\n${list}`,
      userMessage: `[캠페인 의도]\n${input.campaignObjective}`,
      maxTokens: 100,
      temperature: 0,
      companyId: input.companyId,
      source: 'alimtalk-matcher',
    })) || '';
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const key = aiStr(extractJsonFromAiText(m[0])?.purpose);
    if (key === 'none') return 'none';
    return purposeOf(key);
  } catch (err: any) {
    console.error('[AlimtalkAIMatcher] 목적 고르기 실패:', err?.message || err);
    return null;
  }
}

/** ③ · ⑤ 후보 안 AI 순위(차감 = AI 가 고를 것을 낸 때만 · 실패 · 읽지 못함 = 키워드 대체 0원) */
async function rankWithAi(input: MatchInput, pool: Cand[], what: string, purpose: CampaignPurpose | null): Promise<{ rank: Ranked; ai: boolean }> {
  const memoryContext = await buildMemoryPromptContext(input.companyId, 10).catch(() => '');
  const systemPrompt = `당신은 한국 카카오 ${what} 템플릿 매칭 전문가입니다.

목표: 캠페인 의도와 가장 정합되는 템플릿 1건 추천 + 차선 2~3건 추천. 후보는 서버가 목적으로 이미 걸렀다.

매칭 원칙:
1. 캠페인 의도 ↔ 템플릿 본문 · 제목 · 카테고리 이름 · 포함 기준 정합
2. 정합 점수(0~100): 100=완벽 매칭 / 70+=우수 정합 / 50+=가능 / 50 미만=정합 X
3. 정합 점수 50 미만 시 matched=false 반환 (자동완화 절대 금지, AI가 임의 매칭 X)
4. 회사 admin이 검토 + 승인 후 발송 (AI 단독 실행 X)

${memoryContext ? `회사 학습 메모리:\n${memoryContext}\n` : ''}
응답 형식 (valid JSON only, 다른 텍스트 X):
{
  "matched": true|false,
  "best_template_id": "id 또는 null",
  "match_score": 0~100,
  "match_reason": "한국어 매칭 근거 (사용자 노출용, 2~3 문장)",
  "alternatives": [
    { "template_id": "id", "match_score": 0~100, "match_reason": "..." }
  ],
  "suggestion": "정합 0건 시 회사 admin 안내 (matched=false 시만, 한국어)"
}`;
  const userMessage = `[캠페인 의도]
${input.campaignObjective}
${purpose ? `[목적] ${purpose.group} > ${purpose.name}` : ''}

[후보 템플릿 ${pool.length}건]
${pool.map((t, i) => `
${i + 1}. ID: ${t.id}
   템플릿명: ${t.name}
   카테고리: ${t.categoryLine}
   ${t.extra}
   본문: ${t.content.slice(0, 200)}${t.content.length > 200 ? '...' : ''}
`).join('\n')}

위 후보 정독 후 가장 정합되는 1건 + 차선 2~3건 추천 (JSON only).`;
  const ids = new Set(pool.map((c) => c.id));
  let aiResponse = '';
  try {
    aiResponse = (await callAIWithFallback({
      model: 'sonnet', system: systemPrompt, userMessage, maxTokens: 2000, temperature: 0,
      companyId: input.companyId, source: 'alimtalk-matcher',
    })) || '';
  } catch (err: any) {
    console.error('[AlimtalkAIMatcher] AI 호출 실패:', err?.message || err);
    return { rank: keywordRank(pool, input), ai: false };
  }
  try {
    const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { rank: keywordRank(pool, input), ai: false };
    const parsed = extractJsonFromAiText(jsonMatch[0]);
    const score = Number(parsed.match_score) || 0;
    const matched = parsed.matched === true && score >= 50;
    const bestId = matched && ids.has(aiStr(parsed.best_template_id)) ? aiStr(parsed.best_template_id) : null;
    const alts = (Array.isArray(parsed.alternatives) ? parsed.alternatives.slice(0, 3) : [])
      .filter((a: any) => ids.has(aiStr(a?.template_id)) && Number(a?.match_score) >= 30)
      .map((a: any) => ({ id: aiStr(a.template_id), score: Number(a.match_score) || 0, reason: aiStr(a.match_reason) }));
    return {
      rank: { bestId, score, reason: aiStr(parsed.match_reason), alts, suggestion: bestId ? null : (aiStr(parsed.suggestion) || NO_MATCH_SUGGESTION) },
      ai: true,
    };
  } catch (parseErr: any) {
    console.error('[AlimtalkAIMatcher] JSON 파싱 실패:', parseErr?.message);
    return { rank: keywordRank(pool, input), ai: false };
  }
}

/** 순위 → 답(④ 변수 · 차선은 변수 모자란 것을 뒤로) */
function finish(rank: Ranked, pool: AlimtalkTemplate[], mapVars: VarMapper, purpose: CampaignPurpose | null, note: string | null): AlimtalkMatchResult {
  const byId = new Map(pool.map((t) => [t.id, t]));
  const best = rank.bestId ? byId.get(rank.bestId) ?? null : null;
  const bestVars = best ? mapVars(best.content) : { mappings: [], unfilled: [] };
  const alts = rank.alts
    .filter((a) => a.id !== best?.id && byId.has(a.id))
    .map((a) => {
      const t = byId.get(a.id)!;
      const short = mapVars(t.content).unfilled.length > 0;
      return { template: t, matchScore: a.score, matchReason: short ? `${a.reason} · 변수 모자람` : a.reason, short };
    });
  const ordered = [...alts.filter((a) => !a.short), ...alts.filter((a) => a.short)].map(({ short: _s, ...a }) => a);
  return {
    matched: !!best,
    template: best,
    matchScore: rank.score,
    matchReason: rank.reason,
    variableMappings: bestVars.mappings,
    alternativeTemplates: ordered,
    suggestion: best ? null : (rank.suggestion || NO_MATCH_SUGGESTION),
    ...(note ? { note } : {}),
    purpose: purpose ? { key: purpose.key, name: purpose.name } : null,
    unfilledVariables: bestVars.unfilled,
  };
}

function noMatch(suggestion: string, purpose: CampaignPurpose | null): AlimtalkMatchResult {
  return {
    matched: false, template: null, matchScore: 0, matchReason: '', variableMappings: [], alternativeTemplates: [],
    suggestion, purpose: purpose ? { key: purpose.key, name: purpose.name } : null, unfilledVariables: [],
  };
}

const capNote = (n: number): string | null =>
  n > MATCH_CANDIDATES_MAX ? `후보 템플릿 ${n.toLocaleString()}개 중 최근 ${MATCH_CANDIDATES_MAX}개에서 골랐어요.` : null;

// ════════════════════════════════════════════════════════════════════
// 판정 한 곳
// ════════════════════════════════════════════════════════════════════

export async function matchAlimtalkTemplate(input: MatchInput): Promise<AlimtalkMatchResult> {
  const given = input.purposeKey ? purposeOf(input.purposeKey) : null;
  const picked = given ?? (input.purposeKey ? null : await pickPurpose(input));
  const purpose = picked && picked !== 'none' ? picked : null;
  const mapVars = await variableMapperFor(input.companyId);

  if (purpose?.kind === 'ad') return matchBrand(input, purpose, mapVars);

  const all = await sendableTemplates(input.companyId);
  if (all.length === 0) {
    return noMatch('보낼 수 있는 승인 알림톡 템플릿이 없습니다. 알림톡 발송 모달에서 템플릿을 등록 + 검수 통과 후 다시 시도해주세요.', purpose);
  }
  if (picked === 'none') {
    return noMatch('캠페인 의도가 알림톡 목적 목록에 맞지 않아 템플릿을 고르지 않았어요. 브랜드메시지나 문자로 보내거나 맞는 템플릿을 새로 등록해 주세요.', null);
  }

  // 목적을 못 읽음 = 종전 키워드 대체(보낼 수 있는 승인 템플릿 전부 · 0원)
  if (!purpose) {
    const pool = all.slice(0, MATCH_CANDIDATES_MAX);
    return finish(keywordRank(pool.map((t) => templateCand(t, new Map())), input), pool, mapVars, null, capNote(all.length));
  }

  // ③ 두 겹 후보
  const codes = purposeCodes(purpose);
  const tier1 = all.filter((t) => codes.includes(String(t.category || '')));
  const tier2 = all.filter((t) => KAKAO_BROAD_CODES.includes(String(t.category || '')) && !codes.includes(String(t.category || '')));
  if (tier1.length === 0 && tier2.length === 0) {
    return noMatch(`「${purpose.name}」 목적(카테고리 ${purpose.codes.join(', ')})에 맞는 보낼 수 있는 승인 템플릿이 없어요. 그 카테고리로 새 템플릿을 등록해 주세요.`, purpose);
  }
  if (tier1.length === 1) {
    const t = tier1[0];
    return finish({
      bestId: t.id, score: 100,
      reason: `「${purpose.name}」 목적 카테고리(${t.category})의 보낼 수 있는 승인 템플릿이 하나라 바로 골랐어요.`,
      alts: tier2.slice(0, 3).map((x) => ({ id: x.id, score: 0, reason: `넓은 칸(${x.category}) 후보 · 내용이 맞는지 확인해 주세요` })),
      suggestion: null,
    }, [t, ...tier2], mapVars, purpose, null);
  }
  const source = tier1.length ? tier1 : tier2;
  const pool = source.slice(0, MATCH_CANDIDATES_MAX);
  const cats = await categoryLines([...new Set(pool.map((t) => String(t.category || '')).filter(Boolean))]);
  const { result } = await runChargedAi({
    companyId: input.companyId, cost: getCreditCost('alimtalk-matcher'), source: 'alimtalk-matcher',
    run: async () => {
      const r = await rankWithAi(input, pool.map((t) => templateCand(t, cats)), '알림톡', purpose);
      return { r: finish(r.rank, pool, mapVars, purpose, capNote(source.length)), ai: r.ai };
    },
    accept: (x) => x.ai && (!!x.r.template || x.r.alternativeTemplates.length > 0),
  });
  return result.r;
}

/** ⑤ 광고성 목적 = 브랜드메시지 템플릿(ACTIVE · 같은 회사 · 프로필 정상) · 알림톡 후보 0 */
async function matchBrand(input: MatchInput, purpose: CampaignPurpose, mapVars: VarMapper): Promise<AlimtalkMatchResult> {
  const r = await query(
    `SELECT b.id, b.template_key, b.manage_name, b.content, b.chat_bubble_type, b.profile_id, p.profile_name
       FROM brand_message_templates b
       JOIN kakao_sender_profiles p ON p.id = b.profile_id
      WHERE b.company_id = $1::uuid AND UPPER(b.status) = 'ACTIVE' AND COALESCE(p.is_active, true) = true AND ${senderProfileNormalSql('p')}
      ORDER BY b.created_at DESC`,
    [input.companyId],
  );
  const rows = r.rows as any[];
  const ad = '광고성 목적이라 알림톡(정보성 전용)으로 보낼 수 없어요.';
  if (rows.length === 0) return noMatch(`${ad} 보낼 수 있는 브랜드메시지 템플릿이 없어 문자로 보내 주세요.`, purpose);
  const cand = (b: any, score: number, reason: string): BrandCandidate => {
    const v = mapVars(String(b.content || ''));
    return {
      id: String(b.id), templateKey: String(b.template_key), name: String(b.manage_name || ''), content: String(b.content || ''),
      profileId: String(b.profile_id), profileName: b.profile_name ?? null, matchScore: score, matchReason: reason,
      variableMappings: v.mappings, unfilledVariables: v.unfilled,
    };
  };
  const base = { ...noMatch(`${ad} 브랜드메시지 후보를 확인해 주세요.`, purpose) };
  if (rows.length === 1) return { ...base, brandTemplates: [cand(rows[0], 100, '보낼 수 있는 브랜드메시지 템플릿이 하나라 바로 골랐어요.')] };
  const pool = rows.slice(0, MATCH_CANDIDATES_MAX);
  const byId = new Map(pool.map((b) => [String(b.id), b]));
  const { result } = await runChargedAi({
    companyId: input.companyId, cost: getCreditCost('alimtalk-matcher'), source: 'alimtalk-matcher',
    run: async () => {
      const cands: Cand[] = pool.map((b) => ({
        id: String(b.id), name: String(b.manage_name || ''), categoryLine: '브랜드메시지', extra: `말풍선: ${b.chat_bubble_type || 'TEXT'}`,
        content: String(b.content || ''), text: `${b.manage_name || ''} ${b.content || ''}`,
      }));
      const { rank, ai } = await rankWithAi(input, cands, '브랜드메시지', purpose);
      const list = [rank.bestId ? { id: rank.bestId, score: rank.score, reason: rank.reason } : null, ...rank.alts]
        .filter((x): x is { id: string; score: number; reason: string } => !!x && byId.has(x.id))
        .filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i)
        .map((x) => cand(byId.get(x.id), x.score, x.reason));
      const out: AlimtalkMatchResult = { ...base, brandTemplates: list, ...(capNote(rows.length) ? { note: capNote(rows.length)! } : {}) };
      if (!list.length) out.suggestion = `${ad} ${rank.suggestion || '캠페인 의도에 맞는 브랜드메시지 템플릿이 없어요.'}`;
      return { r: out, ai };
    },
    accept: (x) => x.ai && (x.r.brandTemplates?.length ?? 0) > 0,
  });
  return result.r;
}

// ════════════════════════════════════════════════════════════════════
// AI 실패 시 — 키워드 기반 단순 매칭(★ R360 규칙 그대로)
// ════════════════════════════════════════════════════════════════════

function keywordRank(cands: Cand[], input: MatchInput): Ranked {
  const objective = input.campaignObjective.toLowerCase();
  const KEYWORD_MAP: Record<string, string[]> = {
    onboarding: ['가입', '환영', '신규', 'welcome', '시작'],
    repeat: ['재구매', '다시', '또', '구매', '주문', '결제'],
    dormant: ['휴면', '오랜만', '회수', '돌아오', '다시'],
    cart: ['장바구니', '결제', '미완료', '포기', '남아'],
    birthday: ['생일', '축하', '선물', '쿠폰', 'birthday'],
    reservation: ['예약', '방문', '확인'],
    vip: ['vip', 'VIP', '특별', '감사', '우수'],
  };
  // ★ 2026-09-27 한줄로 V2 R360 — 유형이 없으면 **목표에 실제로 있는 키워드만** 쓰고, 템플릿에만 있는 키워드 가산(+5)은 하지 않는다.
  const typed = !!(input.campaignType && KEYWORD_MAP[input.campaignType]);
  const objectiveKeywords = typed
    ? KEYWORD_MAP[input.campaignType as string]
    : Array.from(new Set(Object.values(KEYWORD_MAP).flat())).filter((kw) => objective.includes(kw.toLowerCase()));

  const scored = cands.map((c) => {
    const text = c.text.toLowerCase();
    let score = 0;
    for (const kw of objectiveKeywords) {
      if (objective.includes(kw.toLowerCase()) && text.includes(kw.toLowerCase())) score += 20;
      else if (typed && text.includes(kw.toLowerCase())) score += 5;
    }
    return { id: c.id, score: Math.min(100, score) };
  });
  let best: { id: string; score: number } | null = null;
  for (const s of scored) if (!best || s.score > best.score) best = s;
  const bestScore = best?.score ?? 0;
  const sorted = [...scored].sort((a, b) => b.score - a.score);
  return {
    bestId: bestScore >= 50 && best ? best.id : null,
    score: bestScore,
    reason: bestScore >= 50
      ? `AI 분석 실패. 키워드 기반 fallback 매칭 (정합 점수 ${bestScore}). 회사 admin 검토 권장.`
      : `정합 점수 ${bestScore} 미만. 정합되는 템플릿이 없습니다.`,
    alts: sorted.slice(1, 4).filter((s) => s.score >= 30)
      .map((s) => ({ id: s.id, score: s.score, reason: 'AI 분석 실패. 키워드 기반 단순 매칭 (회사 admin 검토 권장)' })),
    suggestion: bestScore < 50 ? NO_MATCH_SUGGESTION : null,
  };
}
