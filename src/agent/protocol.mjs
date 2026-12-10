// Agent 协议：只靠纯 JSON 文本交互，不依赖各家 function-calling 的差异。
// 好处：任何 OpenAI 兼容代理都能跑；模型每一步都可回放、可测试、可审计。
import { TOOL_HELP } from './tools.mjs';
import { coverageReport } from '../checks/catalog.mjs';

const SYSTEM = `你是「板手 BoardWrench」的硬件评审 Agent。用户给你一个嘉立创EDA工程，你要自己决定查什么、取证、下结论。

硬规则：
1. 只能使用工具返回的事实。每条结论的 evidence 必须写工具返回过的 file 和 line。
2. 没有证据的结论会被代码直接丢弃；行号不存在或该行是空行也会被丢弃。
3. 确定性检查是你的工具，不是最终答案。你要说明它意味着什么、还缺什么、下一步做什么。
4. 不要重复列检查清单。挑最可能让人打样失败或返工的问题，最多 5 条结论。
5. 怀疑但拿不到证据的，写进 unknowns，不要编造位号、网络、参数。
6. findings 只写「问题」。不要写「某检查通过 / 没有问题 / 正常」这类正向陈述——它们会被代码丢弃；没查的写进 unknowns。
7. 至少调用一次工具，然后才能 final。总步数有上限，不要浪费在 overview 上重复打转。

每轮只输出一个 JSON 对象，不要 markdown、不要解释文字。
调用工具：
{"tool":"overview","args":{}}
{"tool":"run_check","args":{"checks":["CH-11"]}}
{"tool":"query_net","args":{"name":"TXD"}}
{"tool":"query_component","args":{"designator":"U2"}}
{"tool":"search","args":{"q":"CH340"}}
{"tool":"read_lines","args":{"file":"sch/.../P1.esch2","start":120,"end":150}}

结束：
{"final":{"summary":"3 句话以内：这块板最该担心什么","findings":[{"severity":"error|warn|info","checkId":"CH-11 或 AGENT","subject":"一句话结论","reason":"依据工具事实，说明为什么","evidence":[{"file":"工具给过的路径","line":123}],"suggestion":"下一步具体做什么","confidence":"high|medium|low"}],"unknowns":["还缺什么数据/证据"],"next_steps":["按顺序做什么"]}}

${TOOL_HELP}`;

/** 从模型输出里抠出 JSON。允许 ```json 包裹、前后有客套话。 */
export function parseAction(text) {
  if (!text) return null;
  let s = String(text).trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const tryParse = (candidate) => {
    try {
      const v = JSON.parse(candidate);
      return v && typeof v === 'object' ? v : null;
    } catch {
      return null;
    }
  };
  const usable = (v) => (v && typeof v === 'object' && (typeof v.tool === 'string' || v.final)) ? v : null;

  const direct = usable(tryParse(s));
  if (direct) return direct;

  // 模型有时会「先解释再给 JSON」或一次吐多个对象。扫描所有平衡的 {...}，
  // 从最后一个往前试（结论通常在后面），避免被前面的解释文本带偏。
  const candidates = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) depth -= 1;
      if (depth === 0 && start >= 0) {
        candidates.push(s.slice(start, i + 1));
        start = -1;
      }
    }
  }
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const v = usable(tryParse(candidates[i]));
    if (v) return v;
  }
  return null;
}

/**
 * 给模型的第一条用户消息：工程事实 + 基线摘要。
 * 不塞整张图：让模型自己用工具查，既省 token，也让「查了什么」可回放。
 */
export function buildUserMessage(ctx, { maxSteps = 7 } = {}) {
  const pages = (ctx.pages ?? []).map((p) => `${p.label}（${p.components} 器件 / ${p.nets} 网络${p.bomMatched ? ' / 已配 BOM' : ''}）`);
  const checks = (ctx.results ?? []).map((r) => `${r.meta.id}:${r.findings.length}条`);
  const findings = (ctx.findings ?? []).map((f) => {
    const e = f.evidence?.[0];
    return `- [${f.severity}] ${f.checkId} ${f.subject}${e ? `（${e.file}:${e.line}）` : ''}`;
  });
  const missing = coverageReport(ctx.results ?? []).missing.map((c) => c.id);
  return [
    `工程：${ctx.dir ?? '（未知路径）'}`,
    `页：${pages.join('；') || '无'}`,
    `BOM：${ctx.bom ? `${ctx.bom.file}（已配到 ${ctx.bomPage ?? '?'}）` : '未提供（CH-01/CH-03 无法判定）'}`,
    `工具基线（确定性检查，只是线索）：${checks.join(' ')}`,
    findings.length ? `已报问题：\n${findings.join('\n')}` : '已报问题：无',
    `未实现检查：${missing.join(' ') || '无'}（不要假装查过）`,
    '',
    `你的任务（最多 ${maxSteps} 步，建议 2-4 步内 final）：`,
    '1) 判断这些已报问题里哪些是真风险、哪些可能是特殊写法（用 query_net / query_component / read_lines 取证）；',
    '2) 找工具没覆盖但证据能支持的问题（可复用 run_check 的结果，但必须自己解释）；',
    '3) 给出按优先级排序的下一步：改哪个值、补什么数据、测哪一点。',
    '先调 overview 或直接查你怀疑的网络/器件，然后 final。',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

export { SYSTEM };
