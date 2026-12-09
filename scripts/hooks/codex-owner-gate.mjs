// codex-owner-gate.mjs — Codex 지적마다 「소유 = 파일:함수」 한 줄(CLAUDE.md review_findings_fix_root_not_symptom ⓪)
// ★2026-11-26 Harold 「그거 하네스에 넣고」 = 지적을 그 자리 수정으로 덧대지 말고, 그 결정을 소유한 함수(CT)부터 묻게 판단 순간에 강제.
// 두 자리(.claude/settings.json):
//   · 알림 = PostToolUse(Read · Bash · PowerShell) · Codex 결과를 읽은 순간(= 고치기 직전) · 매번(짧은 한 줄)
//   · 막기 = PreToolUse(Write · Edit) · 2라운드 이후 요청문(파일 이름 codex…txt · 「N라운드 지적」)에서 `#번호` 줄마다 「소유 =」 가 없으면 쓰기를 막음
// 입력이 깨지면 출력 0 · 종료 0(막기는 위 조건이 확인될 때만)
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const REQ_FILE = /^codex.*\.txt$/i;
const OUT_FILE = /^codex.*\.out$/i;
const RESULT = /Codex Adversarial Review|Verdict:\s*(needs-attention|approve)/;
const REMIND = '[review_findings_fix_root_not_symptom ⓪] Codex 지적을 고치기 전, 지적마다 「소유 = 파일:함수」 한 줄(그 결정을 내리는 함수 하나). 없거나 둘 이상 = 고치지 말고 CT 먼저. 처방이 「확인 · 표시 · 대기 규칙 하나 더」 꼴이면 덧대기 신호. 다음 요청문(codex-주제-rN.txt)의 #번호 지적 줄 바로 아래에 그 줄(없으면 훅이 막음).';

/**
 * 요청문 꼴(본문 글을 해석하지 않음 · 훅 1 ~ 5라운드 = 글에서 라운드 · 선언을 짐작하다 변형마다 샜음):
 *   · 라운드 = 파일 이름 끝 「-rN.txt」(codex-주제-rN.txt) · 없으면 쓰기를 막음
 *   · 2라운드부터 = 「#번호」로 시작하는 지적 줄 바로 아래(빈 줄 건너뜀) 줄이 「소유 = 파일.확장자:함수」 하나(줄 전체가 그 값 · 바깥 백틱만 벗김)
 * 함수 = 이름(글자 · _ · $ 로 시작 · 점으로 이은 메서드 허용) · 줄 번호(L24 · 24 · L24-L26)는 함수가 아님 · 파일 앞 드라이브(C:) 허용
 */
const OWNER_VAL = /^(?:[A-Za-z]:)?[^\s:]+\.[A-Za-z0-9]+:(?!L\d+$)[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const roundOf = (file) => Number(/-r(\d+)\.txt$/i.exec(basename(String(file)))?.[1] ?? NaN);

/** 막을 까닭 목록(없으면 []) · 1라운드 요청문 = null */
export function missingOwners(text, file) {
  const round = roundOf(file);
  if (!Number.isInteger(round) || round < 1) return ['(파일 이름 = codex-주제-rN.txt · N = 1 이상)'];
  if (round === 1) return null;
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const at = lines.flatMap((l, i) => (/^#\d/.test(l) ? [i] : []));
  if (!at.length) return ['(#번호 로 시작하는 지적 줄이 없음)'];
  return at.filter((i) => {
    // 지적 줄 아래로 이어지는 「소유 =」 줄 전부(빈 줄 건너뜀 · 다른 줄이 나오면 끝) = 정확히 하나여야(둘 이상 = 소유가 둘 · 훅 6라운드 #2)
    const own = [];
    for (const l of lines.slice(i + 1)) { if (l === '') continue; if (!/^소유\s*=/.test(l)) break; own.push(l); }
    return own.length !== 1 || !OWNER_VAL.test(own[0].replace(/^소유\s*=\s*/, '').trim().replace(/^`(.*)`$/, '$1'));
  }).map((i) => lines[i].slice(0, 50));
}
/** 쓰기 뒤 파일 내용(Write = content · Edit = 지금 파일에 바꾸기를 적용) */
function nextText(tool, ti) {
  if (tool === 'Write') return String(ti.content ?? '');
  let cur = '';
  try { cur = readFileSync(ti.file_path, 'utf8'); } catch { return String(ti.new_string ?? ''); }
  const a = String(ti.old_string ?? '');
  const b = String(ti.new_string ?? '');
  return ti.replace_all ? cur.split(a).join(b) : cur.replace(a, () => b);
}

function decide(input) {
  const ev = input?.hook_event_name;
  const tool = input?.tool_name;
  const ti = input?.tool_input ?? {};
  if (ev === 'PreToolUse' && (tool === 'Write' || tool === 'Edit') && REQ_FILE.test(basename(String(ti.file_path ?? '')))) {
    const miss = missingOwners(nextText(tool, ti), ti.file_path);
    if (miss && miss.length) {
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: `[review_findings_fix_root_not_symptom ⓪] 요청문 꼴 = 이름 codex-주제-rN.txt · 2라운드부터 #번호 지적 줄 바로 아래 줄에 「소유 = 파일.확장자:함수」 하나. 걸린 곳: ${miss.join(' | ')}. 소유 함수가 없거나 둘 이상이면 고치지 말고 CT 를 먼저 세운 뒤 다시 쓴다.` } };
    }
    return null;
  }
  if (ev === 'PostToolUse') {
    const readOut = tool === 'Read' && OUT_FILE.test(basename(String(ti.file_path ?? '')));
    const shownOut = (tool === 'Bash' || tool === 'PowerShell') && RESULT.test(JSON.stringify(input?.tool_response ?? ''));
    if (readOut || shownOut) return { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: REMIND } };
  }
  return null;
}

if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => {
    try {
      const out = decide(JSON.parse(raw));
      if (!out) process.exit(0);
      process.stdout.write(JSON.stringify(out), () => process.exit(0));
    } catch (e) {
      process.stderr.write(`[codex-owner-gate] ${e?.message ?? e}\n`);
      process.exit(0);
    }
  });
}
